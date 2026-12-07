/** Estado de uma ocorrência de reunião. Entrega, confirmação do aviso e participação ficam separados. */

import fs from "node:fs";
import path from "node:path";
import type { AgendaNoticeConfig } from "../../infrastructure/config.js";
import { meetCodeFromLink } from "../../infrastructure/google/calendar.js";
import { extractMinutesDelay } from "../reminders/parse.js";
import {
  AGENDA_NOTICE_KIND,
  cancelPendingTypedJob,
  enqueueJob,
  listJobsByKind,
  replacePendingJobPayload,
  type JobContext,
  type JobRow,
} from "../runtime/jobs.js";

export type Participation = "desconhecida" | "confirmada" | "recusada";

export interface MeetingOccurrence {
  eventId: string;
  start: string;
  end: string | null;
  title: string;
  when: string;
  link: string | null;
  meetCode: string | null;
  participation: Participation;
  /** A pessoa respondeu ao aviso. A reprodução não liga este campo. */
  avisoConfirmado: boolean;
  avisosEncerrados: boolean;
  motivo: string | null;
  adiadoAte: string | null;
  repeticoes: number;
  ultimoPedidoEm: string | null;
  ultimoSinal: { estado: string; em: string } | null;
}

interface OccurrenceFile {
  versao: 1;
  ocorrencias: MeetingOccurrence[];
}

export type MeetPageState = "preparacao" | "aguardando" | "chamada" | "saida";

const SIGNAL_STATES = new Set<MeetPageState>(["preparacao", "aguardando", "chamada", "saida"]);
const CODE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

export function occurrencePath(dataDir: string): string {
  return path.join(dataDir, "agenda", "ocorrencias-imex.json");
}

export function readOccurrences(dataDir: string): MeetingOccurrence[] {
  const file = occurrencePath(dataDir);
  if (!fs.existsSync(file)) {
    return [];
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as OccurrenceFile;
    if (parsed.versao !== 1 || !Array.isArray(parsed.ocorrencias)) {
      return [];
    }
    return parsed.ocorrencias.filter((item) => item.eventId && item.start);
  } catch {
    return [];
  }
}

export function findOccurrence(dataDir: string, eventId: string, start: string): MeetingOccurrence | null {
  return readOccurrences(dataDir).find((item) => item.eventId === eventId && item.start === start) ?? null;
}

export function saveOccurrence(dataDir: string, occurrence: MeetingOccurrence): MeetingOccurrence {
  const all = readOccurrences(dataDir).filter(
    (item) => !(item.eventId === occurrence.eventId && item.start === occurrence.start),
  );
  all.push(occurrence);
  writeOccurrences(dataDir, all);
  return occurrence;
}

export function rememberOccurrence(
  dataDir: string,
  draft: Omit<MeetingOccurrence, "participation" | "avisoConfirmado" | "avisosEncerrados" | "motivo" | "adiadoAte" | "repeticoes" | "ultimoPedidoEm" | "ultimoSinal">,
): MeetingOccurrence {
  const current = findOccurrence(dataDir, draft.eventId, draft.start);
  if (!current) {
    return saveOccurrence(dataDir, {
      ...draft,
      participation: "desconhecida",
      avisoConfirmado: false,
      avisosEncerrados: false,
      motivo: null,
      adiadoAte: null,
      repeticoes: 0,
      ultimoPedidoEm: null,
      ultimoSinal: null,
    });
  }
  return saveOccurrence(dataDir, {
    ...current,
    end: draft.end,
    title: draft.title,
    when: draft.when,
    link: draft.link,
    meetCode: draft.meetCode,
  });
}

export function closeOccurrence(
  dataDir: string,
  occurrence: MeetingOccurrence,
  motivo: string,
  participation: Participation | null,
  now: Date,
): MeetingOccurrence {
  const next = saveOccurrence(dataDir, {
    ...occurrence,
    avisosEncerrados: true,
    motivo,
    participation: participation ?? occurrence.participation,
    avisoConfirmado: true,
  });
  cancelOccurrenceJobs({ dataDir, now: () => now }, next, motivo);
  return next;
}

export function snoozeOccurrence(dataDir: string, occurrence: MeetingOccurrence, until: Date, now: Date): MeetingOccurrence {
  const next = saveOccurrence(dataDir, {
    ...occurrence,
    adiadoAte: until.toISOString(),
    avisoConfirmado: true,
  });
  const jobs: JobContext = { dataDir, now: () => now };
  for (const job of pendingOf(dataDir, occurrence)) {
    const fireAt = Date.parse(String(job.payload.fireAt ?? ""));
    if (!Number.isFinite(fireAt) || fireAt <= until.getTime()) {
      cancelPendingTypedJob(jobs, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo: "adiado" }, true);
    }
  }
  const key = `${AGENDA_NOTICE_KIND}:imex:${occurrence.eventId}:adiamento:${until.toISOString()}:${occurrence.start}`;
  enqueueJob(jobs, {
    kind: AGENDA_NOTICE_KIND,
    idempotencyKey: key,
    maxAttempts: 1,
    payload: noticePayload(occurrence, "adiamento", null, until.toISOString()),
  });
  return next;
}

export function noteSpokenNotice(
  dataDir: string,
  job: JobRow,
  now: Date,
  avisos: AgendaNoticeConfig,
): void {
  const eventId = String(job.payload.eventId ?? "");
  const start = String(job.payload.start ?? "");
  const current = findOccurrence(dataDir, eventId, start);
  if (!current || current.avisosEncerrados || current.participation !== "desconhecida") {
    return;
  }
  const modo = String(job.payload.modo ?? "");
  const repeticoes = modo === "repeticao" ? current.repeticoes + 1 : current.repeticoes;
  const next = saveOccurrence(dataDir, {
    ...current,
    avisoConfirmado: false,
    repeticoes,
    ultimoPedidoEm: now.toISOString(),
  });
  if (modo !== "atraso" && modo !== "repeticao" && modo !== "adiamento") {
    return;
  }
  const limite = avisos.limiteRepeticoes ?? 3;
  if (next.repeticoes >= limite) {
    return;
  }
  const endMs = next.end ? Date.parse(next.end) : Date.parse(next.start) + (avisos.janelaMinutos ?? 45) * 60_000;
  const fireMs = now.getTime() + (avisos.repetirMinutos ?? 5) * 60_000;
  if (!Number.isFinite(endMs) || fireMs > endMs) {
    return;
  }
  const fireAt = new Date(fireMs).toISOString();
  const key = `${AGENDA_NOTICE_KIND}:imex:${eventId}:repeticao:${next.repeticoes + 1}:${start}`;
  enqueueJob(
    { dataDir, now: () => now },
    {
      kind: AGENDA_NOTICE_KIND,
      idempotencyKey: key,
      maxAttempts: 1,
      payload: noticePayload(next, "repeticao", null, fireAt),
    },
  );
}

export function actionableOccurrences(dataDir: string, now: Date, leadMinutes: number): MeetingOccurrence[] {
  return readOccurrences(dataDir).filter((item) => {
    if (item.avisosEncerrados || item.participation !== "desconhecida") {
      return false;
    }
    const start = Date.parse(item.start);
    const end = item.end ? Date.parse(item.end) : start + 45 * 60_000;
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      return false;
    }
    return now.getTime() >= start - leadMinutes * 60_000 && now.getTime() <= end;
  });
}

export type MeetingReply =
  | { kind: "recusar" }
  | { kind: "adiar"; minutos: number }
  | { kind: "entrei" }
  | { kind: "encerrar" };

export function parseMeetingReply(text: string): MeetingReply | null {
  const folded = fold(text);
  if (!folded) {
    return null;
  }
  if (/^nao vou participar( hoje)?$/.test(folded)) {
    return { kind: "recusar" };
  }
  if (/^ja entrei( na reuniao)?$/.test(folded)) {
    return { kind: "entrei" };
  }
  if (/^ja vou entrar( na reuniao)?$/.test(folded)) {
    return { kind: "adiar", minutos: 5 };
  }
  if (/^encerr(?:a|ar) os avisos( dessa reuniao)?( d[aeo] .+)?$/.test(folded)) {
    return { kind: "encerrar" };
  }
  if (/^me lembra daqui a .+ minutos?$/.test(folded)) {
    const minutos = extractMinutesDelay(text);
    if (minutos === null) {
      return null;
    }
    return { kind: "adiar", minutos };
  }
  return null;
}

export function applyMeetingReply(
  dataDir: string,
  text: string,
  now: Date,
  leadMinutes: number,
): { speak: string; ambiguous: boolean } | null {
  const reply = parseMeetingReply(text);
  if (!reply) {
    return null;
  }
  const open = actionableOccurrences(dataDir, now, leadMinutes);
  const chosen = pickOccurrence(text, open);
  if (open.length === 0 || !chosen) {
    if (open.length > 1) {
      const nomes = open.map((item) => item.title).join(" ou ");
      return { speak: `Há mais de uma reunião agora. Diga o título: ${nomes}.`, ambiguous: true };
    }
    if (/^me lembra daqui a /.test(fold(text))) {
      return null;
    }
    return { speak: "Não há aviso de reunião em aberto.", ambiguous: false };
  }
  if (reply.kind === "adiar") {
    snoozeOccurrence(dataDir, chosen, new Date(now.getTime() + reply.minutos * 60_000), now);
    const quanto = reply.minutos === 1 ? "1 minuto" : `${reply.minutos} minutos`;
    return { speak: `Vou avisar de novo daqui a ${quanto}.`, ambiguous: false };
  }
  if (reply.kind === "entrei") {
    closeOccurrence(dataDir, chosen, "voz_entrada", "confirmada", now);
    return { speak: "Registrei que você entrou. Encerrei os avisos desta reunião.", ambiguous: false };
  }
  if (reply.kind === "recusar") {
    closeOccurrence(dataDir, chosen, "voz_recusa", "recusada", now);
    return { speak: "Encerrei os avisos desta reunião.", ambiguous: false };
  }
  closeOccurrence(dataDir, chosen, "voz_encerrar", null, now);
  return { speak: "Encerrei os avisos desta reunião.", ambiguous: false };
}

export function recordMeetSignal(
  dataDir: string,
  input: { codigo: string; estado: string; instante: string },
  now: Date,
): { participacao: Participation; encerrado: boolean; motivo: string } {
  const codigo = input.codigo.trim().toLowerCase();
  const estado = input.estado.trim().toLowerCase();
  const instante = Date.parse(input.instante);
  if (!CODE.test(codigo) || !SIGNAL_STATES.has(estado as MeetPageState) || !Number.isFinite(instante)) {
    return { participacao: "desconhecida", encerrado: false, motivo: "invalido" };
  }
  if (Math.abs(now.getTime() - instante) > 20_000) {
    return { participacao: "desconhecida", encerrado: false, motivo: "instante" };
  }
  const matches = readOccurrences(dataDir).filter((item) => {
    if (item.meetCode !== codigo || item.avisosEncerrados) {
      return false;
    }
    const start = Date.parse(item.start);
    const end = item.end ? Date.parse(item.end) : start + 45 * 60_000;
    return now.getTime() >= start - 10 * 60_000 && now.getTime() <= end;
  });
  if (matches.length !== 1) {
    return { participacao: "desconhecida", encerrado: false, motivo: matches.length === 0 ? "sem_ocorrencia" : "ambiguo" };
  }
  const marked: MeetingOccurrence = {
    ...(matches[0] as MeetingOccurrence),
    ultimoSinal: { estado, em: new Date(instante).toISOString() },
  };
  if (estado !== "chamada") {
    saveOccurrence(dataDir, marked);
    return { participacao: marked.participation, encerrado: false, motivo: estado };
  }
  const closed = closeOccurrence(dataDir, marked, "detectada", "confirmada", now);
  return { participacao: closed.participation, encerrado: true, motivo: "detectada" };
}

export function noticePayload(
  occurrence: Pick<MeetingOccurrence, "eventId" | "title" | "start" | "end" | "when" | "link" | "meetCode">,
  modo: string,
  lead: number | null,
  fireAt: string,
): Record<string, unknown> {
  return {
    domain: "imex",
    eventId: occurrence.eventId,
    title: occurrence.title,
    start: occurrence.start,
    end: occurrence.end,
    when: occurrence.when,
    link: occurrence.link,
    meetCode: occurrence.meetCode,
    modo,
    antecedenciaMinutos: lead,
    fireAt,
  };
}

export function speechForNotice(payload: Record<string, unknown>, now: Date): string | null {
  const title = String(payload.title ?? "").replace(/\s+/g, " ").trim() || "reunião";
  const when = String(payload.when ?? "").trim();
  const link = typeof payload.link === "string" && payload.link.trim() ? payload.link.trim() : null;
  const modo = String(payload.modo ?? "antecedencia");
  const startMs = Date.parse(String(payload.start ?? ""));
  const suffix = link ? " O link está na notificação." : "";
  if (modo === "antecedencia" || modo === "restante") {
    if (!Number.isFinite(startMs) || startMs <= now.getTime()) {
      return null;
    }
    const base = `Airton, sua reunião ${title} começa daqui a ${formatRemaining(startMs - now.getTime())}`;
    const clock = when && when !== "o dia inteiro" ? `, às ${when}` : "";
    return `${base}${clock}.${suffix}`.replace("..", ".");
  }
  if (!Number.isFinite(startMs)) {
    return null;
  }
  const elapsedMin = Math.max(0, Math.round((now.getTime() - startMs) / 60_000));
  const nome = when ? `${title} das ${when}` : title;
  if (elapsedMin < 1) {
    return `Airton, sua reunião ${nome} começou. Você vai participar?${suffix}`;
  }
  const ha = elapsedMin === 1 ? "há 1 minuto" : `há ${elapsedMin} minutos`;
  return `Airton, a reunião ${nome} começou ${ha}. Você já entrou?${suffix}`;
}

export function validateSignalMessage(value: unknown, now: Date): { codigo: string; estado: MeetPageState; instante: string } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  if (keys.join(",") !== "codigo,estado,instante,origem,versao") {
    return null;
  }
  if (record.versao !== 1 || record.origem !== "meet-participacao") {
    return null;
  }
  if (typeof record.codigo !== "string" || typeof record.estado !== "string" || typeof record.instante !== "string") {
    return null;
  }
  const codigo = record.codigo.trim().toLowerCase();
  const estado = record.estado.trim().toLowerCase();
  const instante = Date.parse(record.instante);
  if (!CODE.test(codigo) || !SIGNAL_STATES.has(estado as MeetPageState) || !Number.isFinite(instante)) {
    return null;
  }
  if (Math.abs(now.getTime() - instante) > 20_000) {
    return null;
  }
  return { codigo, estado: estado as MeetPageState, instante: new Date(instante).toISOString() };
}

export function endOf(start: string, end: string | null, janelaMinutos: number): number {
  const startMs = Date.parse(start);
  if (end) {
    const endMs = Date.parse(end);
    if (Number.isFinite(endMs)) {
      return endMs;
    }
  }
  return startMs + janelaMinutos * 60_000;
}

function cancelOccurrenceJobs(context: JobContext, occurrence: MeetingOccurrence, motivo: string): void {
  for (const job of pendingOf(context.dataDir, occurrence)) {
    cancelPendingTypedJob(context, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo }, true);
  }
}

function pendingOf(dataDir: string, occurrence: MeetingOccurrence): JobRow[] {
  return listJobsByKind(dataDir, AGENDA_NOTICE_KIND).filter(
    (job) =>
      job.state === "pendente" &&
      String(job.payload.eventId ?? "") === occurrence.eventId &&
      String(job.payload.start ?? "") === occurrence.start,
  );
}

function pickOccurrence(text: string, open: MeetingOccurrence[]): MeetingOccurrence | null {
  if (open.length === 1) {
    return open[0] ?? null;
  }
  const folded = fold(text);
  const hits = open.filter((item) => {
    const title = fold(item.title);
    return title.length > 2 && folded.includes(title);
  });
  return hits.length === 1 ? hits[0] ?? null : null;
}

function writeOccurrences(dataDir: string, ocorrencias: MeetingOccurrence[]): void {
  const file = occurrencePath(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const body: OccurrenceFile = { versao: 1, ocorrencias };
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(body)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
  fs.chmodSync(file, 0o600);
}

function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[?!.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(moah|moa)\s+/, "");
}

function formatRemaining(remainingMs: number): string {
  const seconds = Math.round(remainingMs / 1000);
  if (seconds < 45) {
    return "menos de 1 minuto";
  }
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes === 1 ? "1 minuto" : `${minutes} minutos`;
}

export function shiftFireAt(context: JobContext, job: JobRow, fireAt: string): void {
  replacePendingJobPayload(context, job.id, AGENDA_NOTICE_KIND, { ...job.payload, fireAt });
}

export { meetCodeFromLink };
