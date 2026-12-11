/** Consulta da agenda Google pela voz. A fala sai só do que a API devolveu. */

import { DOMAINS, type Domain } from "../../domain/constants.js";
import { AppError } from "../../domain/errors.js";
import type { LlmProvider, LlmToolDefinition } from "../../domain/llm.js";
import { voiceAuthority, evaluatePolicy, validateProposal } from "../../domain/policy.js";
import { isRefusalUtterance, normalizeUtterance, stripWake } from "../../domain/speech-text.js";
import { addCivilDays, civilToday, parseCivilDate } from "../../domain/time.js";
import { listEvents, type CalendarEvent } from "../../infrastructure/google/calendar.js";
import { accessToken, googleAccountDomain, readTokens } from "../../infrastructure/google/oauth.js";
import type { GoogleConfig } from "../../infrastructure/config.js";
import { civilDayUtcRange } from "./agenda-time.js";
import { isReminderRequest, parseLocalReminder, parseReminderChange } from "../reminders/index.js";
import type { VoiceRequestResult } from "../voice/voice-request.js";
import type { WorkLogContext } from "../memory/work-log.js";

export const AGENDA_DATE_SPEECH = "De qual data? Diga hoje, amanhã ou uma data AAAA-MM-DD.";
export const AGENDA_DOMAIN_QUESTION = "De qual domínio: pessoal, imex ou aluai?";
export const AGENDA_DISCONNECTED_SPEECH = "A conta Google ainda não está conectada.";
export const AGENDA_DOMAIN_SPEECH = "Não há agenda conectada para este domínio.";
export const AGENDA_FAILURE_SPEECH = "Não consegui consultar a agenda.";
export const AGENDA_UNQUERIED_SPEECH = "Não vou afirmar um compromisso sem consultar a agenda.";

export type AgendaQueryResult = "ok" | "vazio" | "desconectada" | "falha" | "negada" | "sem-calendario";

export interface AgendaQueryTrace {
  resultado: AgendaQueryResult;
  quantidade: number | null;
  consultou: boolean;
}

export interface AgendaPending {
  data: string | null;
  rotulo: string | null;
  dominio: Domain | null;
}

/** Parâmetros de agenda vindos do modelo. Não carregam título, horário nem evento. */
export interface AgendaToolHint {
  dataTexto: string | null;
  dominio: Domain | null;
}

export type AgendaTurnPlan =
  | { action: "none"; pending: AgendaPending | null }
  | { action: "drop"; pending: null }
  | { action: "ask"; pending: AgendaPending; speak: string }
  | { action: "deny"; pending: AgendaPending; speak: string }
  | { action: "query"; pending: AgendaPending; data: string; rotulo: string };

const AGENDA_TOOL: LlmToolDefinition = {
  name: "consultar_agenda",
  description: "Informa só a data civil AAAA-MM-DD da agenda pedida. Não lista eventos.",
  parameters: {
    type: "object",
    additionalProperties: false,
    properties: {
      data: { type: "string", description: "Data civil AAAA-MM-DD." },
    },
    required: ["data"],
  },
};

export function resolveAgendaDate(
  text: string,
  timeZone: string,
  now: Date,
): { kind: "date"; data: string; label: string } | { kind: "ask" } | { kind: "no" } {
  if (parseReminderChange(text) || parseLocalReminder(text) || isReminderRequest(text)) {
    return { kind: "no" };
  }
  if (!/\b(reuni[oõ]es|reuni[aã]o|agenda|compromissos|calend[aá]rio)\b/i.test(text)) {
    return { kind: "no" };
  }
  const explicit = text.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1];
  if (explicit) {
    const data = parseCivilDate(explicit);
    return { kind: "date", data, label: data };
  }
  const today = civilToday(timeZone, now);
  if (/\bhoje\b/i.test(text)) {
    return { kind: "date", data: today, label: "Hoje" };
  }
  if (/amanh[ãa](?!\p{L})/iu.test(text)) {
    const data = addCivilDays(today, 1);
    return { kind: "date", data, label: "Amanhã" };
  }
  if (/\bontem\b/i.test(text)) {
    const data = addCivilDays(today, -1);
    return { kind: "date", data, label: "Ontem" };
  }
  return { kind: "ask" };
}

const MONTHS: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

const SLOT_FILLER = new Set([
  "a", "o", "as", "os", "da", "de", "do", "das", "dos", "na", "no", "nas", "nos", "e", "eh", "em",
  "pra", "para", "pro", "pelo", "pela", "quero", "queria", "quis", "dizer", "verdade", "corrige",
  "corrigir", "troca", "trocar", "entao", "agora", "dia", "data", "dominio", "conta", "mesmo",
  "essa", "esse", "aquela", "aquele", "sim", "isso", "nao",
]);

/** Data dita pelo usuário. “Hoje”, “amanhã” e “ontem” seguem o relógio e o fuso, não o texto do modelo. */
export function resolveSpokenAgendaDate(
  text: string,
  timeZone: string,
  now: Date,
): { data: string; rotulo: string } | null {
  const norm = stripWake(normalizeUtterance(text));
  const today = civilToday(timeZone, now);
  if (/\bhoje\b/.test(norm)) {
    return { data: today, rotulo: "Hoje" };
  }
  if (/amanha(?!\p{L})/u.test(norm)) {
    return { data: addCivilDays(today, 1), rotulo: "Amanhã" };
  }
  if (/\bontem\b/.test(norm)) {
    return { data: addCivilDays(today, -1), rotulo: "Ontem" };
  }
  const iso = norm.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1];
  if (iso) {
    try {
      const data = parseCivilDate(iso);
      return { data, rotulo: data };
    } catch {
      return null;
    }
  }
  const spelled = norm.match(/\b(\d{1,2}) de (janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?: de (\d{4}))?\b/);
  if (!spelled?.[1] || !spelled[2]) {
    return null;
  }
  const year = spelled[3] ? Number(spelled[3]) : Number(today.slice(0, 4));
  const month = MONTHS[spelled[2]];
  if (!month) {
    return null;
  }
  const data = `${year}-${String(month).padStart(2, "0")}-${String(Number(spelled[1])).padStart(2, "0")}`;
  try {
    return { data: parseCivilDate(data), rotulo: data };
  } catch {
    return null;
  }
}

export function statesScheduleFact(text: string): boolean {
  const norm = normalizeUtterance(text);
  if (!/\b(reuniao|reunioes|compromisso|compromissos)\b/.test(norm)) {
    return false;
  }
  const clock = /\b\d{1,2}h\b/.test(norm) || /\bas \d{1,2}\b/.test(norm) || /\b\d{1,2}:\d{2}\b/.test(text);
  const assertion = /\b(voce tem|tem uma|tem um|tem reuniao|tem compromisso|esta marcada|estao marcadas|marquei|ha uma|sua reuniao|seu compromisso)\b/.test(norm);
  return clock || assertion;
}

export function parseAgendaPending(value: unknown): AgendaPending | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const data = typeof record.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.data) ? record.data : null;
  const rotulo = typeof record.rotulo === "string" && record.rotulo.trim() && record.rotulo.length <= 40 ? record.rotulo : null;
  const dominio = typeof record.dominio === "string" && (DOMAINS as readonly string[]).includes(record.dominio) ? (record.dominio as Domain) : null;
  if (!data && !dominio) {
    return null;
  }
  return { data, rotulo: data ? rotulo : null, dominio };
}

const AGENDA_DATE_KEYS = ["data", "dia", "filtro", "quando", "date"];
const AGENDA_DOMAIN_KEYS = ["dominio", "domain"];

/** Lê data e domínio do valor da ferramenta. Objeto e texto passam pelo mesmo filtro. */
export function agendaHintFromToolValue(value: unknown): AgendaToolHint | null {
  if (typeof value === "string") {
    const text = value.trim();
    if (!text || text.length > 1000) {
      return null;
    }
    return { dataTexto: text.slice(0, 200), dominio: singleDomain(text) };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  let dataTexto: string | null = null;
  let dominio: Domain | null = null;
  for (const key of AGENDA_DATE_KEYS) {
    const raw = record[key];
    if (typeof raw === "string" && raw.trim()) {
      dataTexto = raw.trim().slice(0, 200);
      break;
    }
  }
  for (const key of AGENDA_DOMAIN_KEYS) {
    const raw = record[key];
    if (typeof raw === "string" && raw.trim()) {
      dominio = singleDomain(raw);
      break;
    }
  }
  return { dataTexto, dominio };
}

/** Continua o pedido de agenda. Data e domínio do modelo só preenchem o que a fala e a sessão ainda não fixaram. */
export function planAgendaTurn(input: {
  text: string;
  pending: AgendaPending | null;
  sessionDomain: Domain;
  timeZone: string;
  now: Date;
  model?: AgendaToolHint | null;
}): AgendaTurnPlan {
  const norm = stripWake(normalizeUtterance(input.text));
  if (!norm || isReminderRequest(input.text) || parseLocalReminder(input.text) || parseReminderChange(input.text)) {
    return { action: "none", pending: input.pending };
  }
  if (input.pending && isRefusalUtterance(norm)) {
    return { action: "drop", pending: null };
  }
  const read = isAgendaRead(norm);
  const slot = Boolean(input.pending) && isAgendaSlot(norm);
  const hinted = Boolean(input.model);
  if (!read && !slot && !hinted) {
    return { action: "none", pending: input.pending };
  }
  if (!read && !slot && hinted && !input.pending) {
    return { action: "none", pending: input.pending };
  }
  const spoken = resolveSpokenAgendaDate(norm, input.timeZone, input.now);
  let data = spoken?.data ?? null;
  let rotulo = spoken?.rotulo ?? null;
  if (!data && !input.pending?.data && input.model?.dataTexto) {
    const fromModel = resolveSpokenAgendaDate(input.model.dataTexto, input.timeZone, input.now);
    if (fromModel) {
      data = fromModel.data;
      rotulo = fromModel.rotulo;
    }
  }
  if (!data) {
    data = input.pending?.data ?? null;
    rotulo = input.pending?.rotulo ?? rotulo;
  }
  const named = domainsNamed(norm);
  let dominio = input.pending?.dominio ?? null;
  if (named.length > 1) {
    dominio = null;
  } else if (named.length === 1 && named[0] !== input.sessionDomain) {
    return denyAgendaDomain(named[0]!, input.sessionDomain, data, rotulo, input.timeZone, input.now);
  } else if (named.length === 1) {
    dominio = named[0]!;
  } else if (!dominio && !spoken && input.model?.dominio) {
    if (input.model.dominio !== input.sessionDomain) {
      return denyAgendaDomain(input.model.dominio, input.sessionDomain, data, rotulo, input.timeZone, input.now);
    }
    dominio = input.model.dominio;
  }
  const pending = { data, rotulo, dominio };
  if (!data) {
    return { action: "ask", pending, speak: AGENDA_DATE_SPEECH };
  }
  if (!dominio) {
    return { action: "ask", pending, speak: AGENDA_DOMAIN_QUESTION };
  }
  return { action: "query", pending, data, rotulo: rotulo ?? data };
}

function denyAgendaDomain(
  domain: Domain,
  sessionDomain: Domain,
  data: string | null,
  rotulo: string | null,
  timeZone: string,
  now: Date,
): AgendaTurnPlan {
  const decision = evaluatePolicy(
    validateProposal({
      action: "consultar",
      tool: "consultar_agenda",
      agent: "voz",
      domain,
      target: domain,
      parameters: { data: data ?? civilToday(timeZone, now) },
    }),
    voiceAuthority(sessionDomain),
  );
  return { action: "deny", pending: { data, rotulo, dominio: null }, speak: decision.reason };
}

function singleDomain(text: string): Domain | null {
  const named = domainsNamed(stripWake(normalizeUtterance(text)));
  return named.length === 1 ? named[0]! : null;
}

function isAgendaRead(norm: string): boolean {
  const noun = /\b(reunioes|reuniao|agenda|compromissos|compromisso|calendario)\b/.test(norm);
  const read = /\b(tenho|tem|tinha|quais|qual|alguma|algum|consulta|consultar|olha|veja|ver|lista|listar|mostra|mostrar|minha|minhas|meu|meus|existe|existem)\b/.test(norm);
  return noun && read;
}

function domainsNamed(norm: string): Domain[] {
  return DOMAINS.filter((domain) => new RegExp(`\\b${domain}\\b`).test(norm));
}

function isAgendaSlot(norm: string): boolean {
  const dated = /\b(hoje|amanha|ontem)\b/.test(norm) || /\b\d{4}-\d{2}-\d{2}\b/.test(norm) || /\b\d{1,2} de (janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/.test(norm);
  const named = domainsNamed(norm).length > 0;
  if (!dated && !named) {
    return false;
  }
  const rest = norm
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
    .replace(/\b\d{1,2}\b/g, " ")
    .replace(/\b(hoje|amanha|ontem|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|pessoal|imex|aluai)\b/g, " ");
  return rest.split(" ").filter(Boolean).every((token) => SLOT_FILLER.has(token));
}

export function speakAgenda(label: string, events: Array<Pick<CalendarEvent, "title" | "when" | "allDay">>): string {
  if (events.length === 0) {
    return `${label}: não há reuniões.`;
  }
  const items = events.map((event) =>
    event.allDay ? `${event.when}, ${event.title}` : `${event.when}, ${event.title}`,
  );
  return `${label}: ${items.join(". ")}.`;
}

export async function answerAgendaQuestion(input: {
  context: WorkLogContext;
  domain: Domain;
  text: string;
  google: GoogleConfig;
  provider: LlmProvider | null;
  fetchImpl?: typeof fetch;
  resolved?: { data: string; label: string };
}): Promise<VoiceRequestResult | null> {
  let resolved = input.resolved ? { kind: "date" as const, data: input.resolved.data, label: input.resolved.label } : resolveAgendaDate(input.text, input.context.timeZone, input.context.now());
  if (resolved.kind === "no") {
    return null;
  }
  if (resolved.kind === "ask" && input.provider && input.provider.id !== "simulator") {
    const data = await dateFromModel(input.provider, input.text, civilToday(input.context.timeZone, input.context.now()));
    resolved = data ? { kind: "date", data, label: data } : { kind: "ask" };
  }
  if (resolved.kind === "ask") {
    return { status: "unavailable", terminal: AGENDA_DATE_SPEECH, speak: AGENDA_DATE_SPEECH, tool: "consultar_agenda" };
  }
  const decision = evaluatePolicy(
    validateProposal({
      action: "consultar",
      tool: "consultar_agenda",
      agent: "voz",
      domain: input.domain,
      target: input.domain,
      parameters: { data: resolved.data },
    }),
    voiceAuthority(input.domain),
  );
  if (decision.decision !== "allow") {
    return { status: "denied", terminal: decision.reason, speak: null, tool: "consultar_agenda", agenda: { resultado: "negada", quantidade: null, consultou: false } };
  }
  const calendarId = input.google.calendarios[input.domain];
  if (!calendarId) {
    return agendaAnswer("unavailable", AGENDA_DOMAIN_SPEECH, { resultado: "sem-calendario", quantidade: null, consultou: false });
  }
  const account = googleAccountDomain(input.domain);
  if (!account || !readTokens(input.context.dataDir, account)) {
    return agendaAnswer("unavailable", AGENDA_DISCONNECTED_SPEECH, { resultado: "desconectada", quantidade: null, consultou: false });
  }
  if (!input.google.clientId) {
    return {
      status: "unavailable",
      terminal: "Falta o clientId Google na configuração.",
      speak: "A agenda ainda não tem o identificador do aplicativo.",
      tool: "consultar_agenda",
      agenda: { resultado: "falha", quantidade: null, consultou: false },
    };
  }
  let consultou = false;
  try {
    const token = await accessToken(
      { clientId: input.google.clientId, clientSecret: input.google.clientSecret },
      input.context.dataDir,
      account,
      input.fetchImpl,
      input.context.now(),
    );
    const range = civilDayUtcRange(resolved.data, input.context.timeZone);
    consultou = true;
    const events = await listEvents(
      {
        accessToken: token,
        calendarId,
        timeMin: range.timeMin,
        timeMax: range.timeMax,
        timeZone: input.context.timeZone,
      },
      input.fetchImpl,
    );
    const speak = speakAgenda(resolved.label, events);
    const trace = events.length === 0
      ? { resultado: "vazio" as const, quantidade: 0, consultou: true }
      : { resultado: "ok" as const, quantidade: events.length, consultou: true };
    return agendaAnswer("ok", speak, trace);
  } catch (error) {
    const message = error instanceof AppError ? error.message : AGENDA_FAILURE_SPEECH;
    return agendaAnswer("unavailable", message, { resultado: "falha", quantidade: null, consultou });
  }
}

function agendaAnswer(status: VoiceRequestResult["status"], speak: string, agenda: AgendaQueryTrace): VoiceRequestResult {
  return { status, terminal: speak, speak, tool: "consultar_agenda", agenda };
}

async function dateFromModel(provider: LlmProvider, text: string, today: string): Promise<string | null> {
  try {
    const completion = await provider.complete({
      messages: [
        {
          role: "system",
          content: `Hoje é ${today}. Se o pedido for de agenda, chame consultar_agenda com a data AAAA-MM-DD. Não invente eventos.`,
        },
        { role: "user", content: text },
      ],
      tools: [AGENDA_TOOL],
    });
    const call = completion.toolCalls.find((item) => item.name === "consultar_agenda");
    const args = call?.arguments;
    const data = typeof args === "object" && args !== null && "data" in args ? String((args as { data?: unknown }).data ?? "") : "";
    return data ? parseCivilDate(data) : null;
  } catch {
    return null;
  }
}

