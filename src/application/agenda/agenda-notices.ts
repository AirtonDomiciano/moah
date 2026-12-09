/** Avisos proativos da agenda Imex. A consulta é horária; a fala usa a fila local. */

import fs from "node:fs";
import path from "node:path";
import type { Domain } from "../../domain/constants.js";
import { civilToday } from "../../domain/time.js";
import type { AgendaNoticeConfig, GoogleConfig } from "../../infrastructure/config.js";
import { listEvents, type CalendarEvent } from "../../infrastructure/google/calendar.js";
import { accessToken, googleAccountDomain, readTokens } from "../../infrastructure/google/oauth.js";
import { AGENDA_AUTH_FAILURE, AGENDA_QUERY_FAILURE } from "../../infrastructure/google/calendar.js";
import { AppError } from "../../domain/errors.js";
import { civilDayUtcRange } from "./agenda-time.js";
import {
  AGENDA_NOTICE_KIND,
  cancelPendingTypedJob,
  concludePendingTypedJob,
  enqueueJob,
  listJobsByKind,
  replacePendingJobPayload,
  reservePendingJob,
  type JobContext,
  type JobRow,
  type JobState,
} from "../runtime/jobs.js";
import {
  closeOccurrence,
  endOf,
  findOccurrence,
  noteSpokenNotice,
  readOccurrences,
  rememberOccurrence,
  speechForNotice,
} from "./meeting-followup.js";

export const AGENDA_REFRESH_MS = 60 * 60 * 1000;
export const AGENDA_RETRY_MS = 5 * 60 * 1000;

export interface AgendaCachedEvent {
  id: string;
  title: string;
  start: string | null;
  end: string | null;
  allDay: boolean;
  link: string | null;
  meetCode: string | null;
  declined: boolean;
  when: string;
}

interface AgendaDayCache {
  versao: 2;
  domain: "imex";
  day: string;
  timeZone: string;
  fetchedAt: string | null;
  attemptedAt: string;
  stale: boolean;
  semDados: boolean;
  events: AgendaCachedEvent[];
}

export interface AgendaSyncResult {
  ativo: boolean;
  habilitado: boolean;
  dominio: string;
  dia: string | null;
  stale: boolean;
  consultou: boolean;
  notificarDesatualizada: boolean;
  atualizada: boolean;
  avisosPendentes: number;
  proximaConsultaSegundos: number;
  falha: "rede" | "autenticacao" | "sem_conta" | "api" | null;
  diagnostico: string | null;
}

export function agendaCachePath(dataDir: string, domain: string, day: string): string {
  return path.join(dataDir, "agenda", `${domain}-${day}.json`);
}

export function agendaNoticePhrase(title: string, remainingMs: number): string | null {
  if (remainingMs <= 0) {
    return null;
  }
  const corpo = title.replace(/\s+/g, " ").trim() || "reunião";
  return `Airton, sua reunião ${corpo} começa daqui a ${formatRemaining(remainingMs)}.`;
}

export async function syncImexAgendaNotices(input: {
  dataDir: string;
  timeZone: string;
  now: Date;
  domain: Domain;
  google: GoogleConfig;
  avisos: AgendaNoticeConfig;
  fetchImpl?: typeof fetch;
  force?: boolean;
}): Promise<AgendaSyncResult> {
  if (input.domain !== "imex") {
    return inactive(input.domain, false);
  }
  const jobs: JobContext = { dataDir: input.dataDir, now: () => input.now };
  const avisos = withNoticeDefaults(input.avisos);
  const day = civilToday(input.timeZone, input.now);
  if (!avisos.habilitado) {
    cancelPending(jobs, input.domain, () => true, "desligado", true);
    return { ...inactive(input.domain, false), dia: day, habilitado: false };
  }
  dropOtherDays(input.dataDir, input.domain, day);
  cancelPending(jobs, input.domain, (job) => String(job.payload.day ?? "") !== day, "ausente", true);
  const cache = readCache(input.dataDir, input.domain, day);
  const due = input.force === true || shouldConsult(cache, input.now.getTime());
  if (!due && cache) {
    if (!cache.semDados) {
      reconcile(jobs, input.domain, day, cache.events, avisos, input.now, input.timeZone);
    }
    return resultOf(input.dataDir, input.domain, day, cache, input.now, false, false, false);
  }
  const loaded = await loadToday(input, day);
  if (loaded.ok) {
    const fresh = writeCache({
      versao: 2,
      domain: "imex",
      day,
      timeZone: input.timeZone,
      fetchedAt: input.now.toISOString(),
      attemptedAt: input.now.toISOString(),
      stale: false,
      semDados: false,
      events: loaded.events,
    }, input.dataDir);
    reconcile(jobs, input.domain, day, fresh.events, avisos, input.now, input.timeZone);
    return resultOf(input.dataDir, input.domain, day, fresh, input.now, true, false, cache?.stale === true);
  }
  const previous = cache && !cache.semDados ? cache : null;
  const stale = writeCache(
    {
      versao: 2,
      domain: "imex",
      day,
      timeZone: input.timeZone,
      fetchedAt: previous?.fetchedAt ?? null,
      attemptedAt: input.now.toISOString(),
      stale: true,
      semDados: previous === null,
      events: previous?.events ?? [],
    },
    input.dataDir,
  );
  if (previous) {
    reconcile(jobs, input.domain, day, previous.events, avisos, input.now, input.timeZone);
  }
  return resultOf(input.dataDir, input.domain, day, stale, input.now, true, previous ? !previous.stale : true, false, loaded.falha, loaded.diagnostico);
}

export function settleAgendaNotice(
  context: JobContext,
  id: string,
  outcome: "entregue" | "falha" | "descartado",
  error: string | null,
): { changed: boolean; state: JobState | null; junto: number } {
  const current = listJobsByKind(context.dataDir, AGENDA_NOTICE_KIND).find((job) => job.id === id);
  if (!current || current.state !== "pendente") {
    return { changed: false, state: current?.state ?? null, junto: 0 };
  }
  if (outcome === "falha") {
    const changed = concludePendingTypedJob(context, id, AGENDA_NOTICE_KIND, "falha", { entregue: false, falado: false }, error);
    return { changed, state: changed ? "falha" : current.state, junto: 0 };
  }
  if (outcome === "descartado") {
    const changed = cancelPendingTypedJob(context, id, AGENDA_NOTICE_KIND, { descartado: true, motivo: "iniciada" }, false);
    const junto = closeEvent(context, current, (job) => job.id !== id && preStart(job), "iniciada", false);
    return { changed, state: changed ? "cancelada" : current.state, junto };
  }
  const changed = concludePendingTypedJob(
    context,
    id,
    AGENDA_NOTICE_KIND,
    "concluida",
    { entregue: true, falado: true, confirmado: false },
    null,
  );
  const agora = context.now().getTime();
  const junto = closeDeliveredTogether(context, current, agora);
  if (changed) {
    noteSpokenNotice(context.dataDir, current, context.now(), limitsFrom(current));
  }
  return { changed, state: changed ? "concluida" : current.state, junto };
}

function closeDeliveredTogether(context: JobContext, current: JobRow, agora: number): number {
  let junto = 0;
  for (const job of pendingSameEvent(context.dataDir, current)) {
    if (job.id === current.id) {
      continue;
    }
    const fireAt = Date.parse(String(job.payload.fireAt ?? ""));
    if (!preStart(current) || !preStart(job)) {
      continue;
    }
    if (!Number.isFinite(fireAt) || fireAt > agora) {
      continue;
    }
    const changed = concludePendingTypedJob(
      context,
      job.id,
      AGENDA_NOTICE_KIND,
      "concluida",
      { entregue: true, junto: true, falado: false },
      null,
    );
    if (changed) {
      junto += 1;
    }
  }
  return junto;
}

function closeEvent(
  context: JobContext,
  current: JobRow,
  include: (job: JobRow) => boolean,
  motivo: string,
  releaseKey: boolean,
): number {
  let closed = 0;
  for (const job of pendingSameEvent(context.dataDir, current)) {
    if (!include(job)) {
      continue;
    }
    const changed = cancelPendingTypedJob(
      context,
      job.id,
      AGENDA_NOTICE_KIND,
      { descartado: true, motivo },
      releaseKey,
    );
    if (changed) {
      closed += 1;
    }
  }
  return closed;
}

function pendingSameEvent(dataDir: string, current: JobRow): JobRow[] {
  const eventId = String(current.payload.eventId ?? "");
  const domain = String(current.payload.domain ?? "");
  return listJobsByKind(dataDir, AGENDA_NOTICE_KIND).filter(
    (job) => job.state === "pendente" && String(job.payload.eventId ?? "") === eventId && String(job.payload.domain ?? "") === domain,
  );
}

async function loadToday(
  input: {
    dataDir: string;
    timeZone: string;
    now: Date;
    google: GoogleConfig;
    fetchImpl?: typeof fetch;
  },
  day: string,
): Promise<{ ok: true; events: AgendaCachedEvent[] } | { ok: false; falha: NonNullable<AgendaSyncResult["falha"]>; diagnostico: string }> {
  const calendarId = input.google.calendarios.imex;
  const account = googleAccountDomain("imex");
  if (!calendarId || !account || !input.google.clientId || !readTokens(input.dataDir, account)) {
    return { ok: false, falha: "sem_conta", diagnostico: "A conta Google da Imex não está conectada." };
  }
  try {
    const token = await accessToken(
      { clientId: input.google.clientId, clientSecret: input.google.clientSecret },
      input.dataDir,
      account,
      input.fetchImpl,
      input.now,
    );
    const range = civilDayUtcRange(day, input.timeZone);
    const events = await listEvents(
      {
        accessToken: token,
        calendarId,
        timeMin: range.timeMin,
        timeMax: range.timeMax,
        timeZone: input.timeZone,
      },
      input.fetchImpl,
    );
    return { ok: true, events: events.map(toCached) };
  } catch (error) {
    const message = error instanceof AppError ? error.message : AGENDA_QUERY_FAILURE;
    if (message === AGENDA_AUTH_FAILURE) {
      return { ok: false, falha: "autenticacao", diagnostico: message };
    }
    if (message.includes("Calendar API")) {
      return { ok: false, falha: "api", diagnostico: message };
    }
    return { ok: false, falha: "rede", diagnostico: AGENDA_QUERY_FAILURE };
  }
}

function reconcile(
  jobs: JobContext,
  domain: Domain,
  day: string,
  events: AgendaCachedEvent[],
  avisos: AgendaNoticeConfig,
  now: Date,
  timeZone: string,
): void {
  retireMissing(jobs, events, now);
  const history = listJobsByKind(jobs.dataDir, AGENDA_NOTICE_KIND).filter((job) => String(job.payload.domain ?? "") === domain);
  const desired = new Set<string>();
  for (const event of events) {
    if (!event.id) {
      continue;
    }
    const startMs = event.start ? Date.parse(event.start) : Number.NaN;
    const pendingEvent = history.filter((job) => job.state === "pendente" && String(job.payload.eventId ?? "") === event.id);
    if (event.allDay || !Number.isFinite(startMs)) {
      for (const job of pendingEvent) {
        cancelPendingTypedJob(jobs, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo: "ausente" }, true);
      }
      continue;
    }
    const start = new Date(startMs).toISOString();
    const endMs = endOf(start, event.end, avisos.janelaMinutos ?? 45);
    if (event.declined) {
      const occurrence = rememberOccurrence(jobs.dataDir, draftOf(event, start));
      closeOccurrence(jobs.dataDir, occurrence, "convite_recusado", null, now);
      continue;
    }
    if (now.getTime() > endMs) {
      for (const job of pendingEvent) {
        cancelPendingTypedJob(jobs, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo: "expirada" }, true);
      }
      continue;
    }
    const occurrence = rememberOccurrence(jobs.dataDir, draftOf(event, start));
    if (occurrence.avisosEncerrados || occurrence.participation !== "desconhecida") {
      for (const job of pendingEvent) {
        if (String(job.payload.start ?? "") === start) {
          cancelPendingTypedJob(jobs, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo: occurrence.motivo ?? "encerrado" }, true);
        }
      }
      continue;
    }
    const adiado = occurrence.adiadoAte ? Date.parse(occurrence.adiadoAte) : Number.NaN;
    const plans = Number.isFinite(adiado) && adiado > now.getTime()
      ? plansWhileSnoozed(event, start, adiado)
      : followPlans(event, start, startMs, endMs, avisos, now, history);
    for (const plan of plans) {
      desired.add(plan.key);
      ensureNotice(jobs, domain, day, event, start, plan, avisos, timeZone);
    }
    for (const job of pendingEvent) {
      if (String(job.payload.start ?? "") !== start) {
        continue;
      }
      if (String(job.payload.modo ?? "") === "repeticao" && job.idempotencyKey) {
        const fire = Date.parse(String(job.payload.fireAt ?? ""));
        if (Number.isFinite(fire) && fire <= endMs) {
          desired.add(job.idempotencyKey);
        }
      }
      if (job.idempotencyKey && !desired.has(job.idempotencyKey)) {
        cancelPendingTypedJob(jobs, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo: "substituido" }, true);
      }
    }
  }
  const live = new Set(events.map((event) => event.id).filter((id) => id !== ""));
  for (const job of history) {
    if (job.state !== "pendente" || String(job.payload.day ?? "") !== day) {
      continue;
    }
    const eventId = String(job.payload.eventId ?? "");
    if (!live.has(eventId)) {
      cancelPendingTypedJob(jobs, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo: "ausente" }, true);
      continue;
    }
    if (job.idempotencyKey && !desired.has(job.idempotencyKey)) {
      const started = Date.parse(String(job.payload.start ?? "")) <= now.getTime();
      cancelPendingTypedJob(
        jobs,
        job.id,
        AGENDA_NOTICE_KIND,
        { descartado: true, motivo: started ? "iniciada" : "ausente" },
        !started,
      );
    }
  }
}

function retireMissing(jobs: JobContext, events: AgendaCachedEvent[], now: Date): void {
  for (const occurrence of readOccurrences(jobs.dataDir)) {
    if (occurrence.avisosEncerrados) {
      continue;
    }
    const event = events.find((item) => item.id === occurrence.eventId);
    if (!event) {
      closeOccurrence(jobs.dataDir, occurrence, "cancelada", null, now);
      continue;
    }
    if (event.start && event.start !== occurrence.start) {
      closeOccurrence(jobs.dataDir, occurrence, "horario_alterado", null, now);
    }
  }
}

interface NoticePlan {
  key: string;
  modo: "restante" | "antecedencia" | "inicio" | "atraso" | "adiamento";
  lead: number | null;
  fireAt: string;
}

function followPlans(
  event: AgendaCachedEvent,
  start: string,
  startMs: number,
  endMs: number,
  avisos: AgendaNoticeConfig,
  now: Date,
  history: JobRow[],
): NoticePlan[] {
  const plans: NoticePlan[] = [];
  const atrasoMs = startMs + (avisos.atrasoMinutos ?? 5) * 60_000;
  if (startMs > now.getTime()) {
    plans.push(...planNotices(event, start, startMs, avisos.antecedenciasMinutos, now, history));
    plans.push({ key: noticeKey(event.id, start, "inicio", null), modo: "inicio", lead: null, fireAt: new Date(startMs).toISOString() });
    if (atrasoMs < endMs) {
      plans.push({ key: noticeKey(event.id, start, "atraso", null), modo: "atraso", lead: avisos.atrasoMinutos ?? 5, fireAt: new Date(atrasoMs).toISOString() });
    }
    return plans;
  }
  const delivered = (modo: string) =>
    history.some(
      (job) =>
        job.state === "concluida" &&
        String(job.payload.eventId ?? "") === event.id &&
        String(job.payload.start ?? "") === start &&
        String(job.payload.modo ?? "") === modo,
    );
  if (now.getTime() < atrasoMs && !delivered("inicio")) {
    plans.push({ key: noticeKey(event.id, start, "inicio", null), modo: "inicio", lead: null, fireAt: now.toISOString() });
  }
  if (atrasoMs < endMs && !delivered("atraso")) {
    const fireMs = Math.max(atrasoMs, now.getTime());
    plans.push({
      key: noticeKey(event.id, start, "atraso", null),
      modo: "atraso",
      lead: avisos.atrasoMinutos ?? 5,
      fireAt: new Date(fireMs).toISOString(),
    });
  }
  return plans;
}

function plansWhileSnoozed(event: AgendaCachedEvent, start: string, adiadoMs: number): NoticePlan[] {
  const fireAt = new Date(adiadoMs).toISOString();
  return [
    {
      key: `${AGENDA_NOTICE_KIND}:imex:${event.id}:adiamento:${fireAt}:${start}`,
      modo: "adiamento",
      lead: null,
      fireAt,
    },
  ];
}

function planNotices(
  event: AgendaCachedEvent,
  start: string,
  startMs: number,
  leads: number[],
  now: Date,
  history: JobRow[],
): NoticePlan[] {
  const future: Array<{ lead: number; fireAt: string }> = [];
  const missed: number[] = [];
  for (const lead of [...leads].sort((left, right) => right - left)) {
    const fireMs = startMs - lead * 60_000;
    if (fireMs > now.getTime()) {
      future.push({ lead, fireAt: new Date(fireMs).toISOString() });
    } else {
      missed.push(lead);
    }
  }
  const sameStart = history.filter((job) => String(job.payload.eventId ?? "") === event.id && String(job.payload.start ?? "") === start);
  const delivered = sameStart.some((job) => job.state === "concluida");
  const pendingAny = sameStart.some((job) => job.state === "pendente");
  const plans: NoticePlan[] = [];
  if (missed.length > 0 && !delivered && !pendingAny) {
    plans.push({
      key: noticeKey(event.id, start, "restante", null),
      modo: "restante",
      lead: null,
      fireAt: now.toISOString(),
    });
  }
  for (const item of future) {
    plans.push({
      key: noticeKey(event.id, start, "antecedencia", item.lead),
      modo: "antecedencia",
      lead: item.lead,
      fireAt: item.fireAt,
    });
  }
  return plans;
}

function ensureNotice(
  jobs: JobContext,
  domain: Domain,
  day: string,
  event: AgendaCachedEvent,
  start: string,
  plan: NoticePlan,
  avisos: AgendaNoticeConfig,
  timeZone: string,
): void {
  const existing = listJobsByKind(jobs.dataDir, AGENDA_NOTICE_KIND).find((job) => job.idempotencyKey === plan.key);
  const payload = {
    domain,
    eventId: event.id,
    title: event.title,
    start,
    end: event.end,
    day,
    when: event.when,
    link: event.link,
    meetCode: event.meetCode,
    timeZone,
    modo: plan.modo,
    antecedenciaMinutos: plan.lead,
    fireAt: plan.fireAt,
    repetirMinutos: avisos.repetirMinutos,
    limiteRepeticoes: avisos.limiteRepeticoes,
    janelaMinutos: avisos.janelaMinutos,
    atrasoMinutos: avisos.atrasoMinutos,
  };
  if (!existing) {
    enqueueJob(jobs, { kind: AGENDA_NOTICE_KIND, payload, idempotencyKey: plan.key, maxAttempts: 1 });
    return;
  }
  if (existing.state !== "pendente") {
    return;
  }
  if (String(existing.payload.title ?? "") !== event.title) {
    replacePendingJobPayload(jobs, existing.id, AGENDA_NOTICE_KIND, { ...existing.payload, title: event.title });
  }
}

function noticeKey(eventId: string, start: string, modo: NoticePlan["modo"], lead: number | null): string {
  if (modo === "restante" || modo === "inicio" || modo === "atraso") {
    return `${AGENDA_NOTICE_KIND}:imex:${eventId}:${modo}:${start}`;
  }
  if (modo === "adiamento") {
    return `${AGENDA_NOTICE_KIND}:imex:${eventId}:adiamento:${start}`;
  }
  return `${AGENDA_NOTICE_KIND}:imex:${eventId}:antecedencia:${lead}:${start}`;
}

function cancelPending(
  jobs: JobContext,
  domain: Domain,
  include: (job: JobRow) => boolean,
  motivo: string,
  releaseKey: boolean,
): void {
  for (const job of listJobsByKind(jobs.dataDir, AGENDA_NOTICE_KIND)) {
    if (job.state !== "pendente" || String(job.payload.domain ?? "") !== domain || !include(job)) {
      continue;
    }
    cancelPendingTypedJob(jobs, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo }, releaseKey);
  }
}

function shouldConsult(cache: AgendaDayCache | null, now: number): boolean {
  if (!cache) {
    return true;
  }
  if (cache.stale || cache.semDados || !cache.fetchedAt) {
    return now - Date.parse(cache.attemptedAt) >= AGENDA_RETRY_MS;
  }
  return now - Date.parse(cache.fetchedAt) >= AGENDA_REFRESH_MS;
}

function resultOf(
  dataDir: string,
  domain: string,
  day: string,
  cache: AgendaDayCache,
  now: Date,
  consultou: boolean,
  notificarDesatualizada: boolean,
  atualizada: boolean,
  falha: AgendaSyncResult["falha"] = null,
  diagnostico: string | null = null,
): AgendaSyncResult {
  const avisosPendentes = listJobsByKind(dataDir, AGENDA_NOTICE_KIND).filter(
    (job) => job.state === "pendente" && String(job.payload.domain ?? "") === domain,
  ).length;
  return {
    ativo: true,
    habilitado: true,
    dominio: domain,
    dia: day,
    stale: cache.stale,
    consultou,
    notificarDesatualizada,
    atualizada,
    avisosPendentes,
    proximaConsultaSegundos: secondsUntil(cache, now.getTime()),
    falha,
    diagnostico,
  };
}

function secondsUntil(cache: AgendaDayCache, now: number): number {
  const base =
    cache.stale || !cache.fetchedAt ? Date.parse(cache.attemptedAt) + AGENDA_RETRY_MS : Date.parse(cache.fetchedAt) + AGENDA_REFRESH_MS;
  return Math.max(1, Math.ceil((base - now) / 1000));
}

function inactive(domain: string, habilitado: boolean): AgendaSyncResult {
  return {
    ativo: false,
    habilitado,
    dominio: domain,
    dia: null,
    stale: false,
    consultou: false,
    notificarDesatualizada: false,
    atualizada: false,
    avisosPendentes: 0,
    proximaConsultaSegundos: AGENDA_REFRESH_MS / 1000,
    falha: null,
    diagnostico: null,
  };
}

function toCached(event: CalendarEvent): AgendaCachedEvent {
  return {
    id: event.id,
    title: event.title,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    link: event.link,
    meetCode: event.meetCode,
    declined: event.declined,
    when: event.when,
  };
}

function formatRemaining(remainingMs: number): string {
  const seconds = Math.round(remainingMs / 1000);
  if (seconds < 45) {
    return "menos de 1 minuto";
  }
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes === 1 ? "1 minuto" : `${minutes} minutos`;
}

function readCache(dataDir: string, domain: string, day: string): AgendaDayCache | null {
  const file = agendaCachePath(dataDir, domain, day);
  if (!fs.existsSync(file)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as AgendaDayCache;
    if (parsed.versao !== 2 || parsed.domain !== domain || parsed.day !== day || !Array.isArray(parsed.events)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(cache: AgendaDayCache, dataDir: string): AgendaDayCache {
  const file = agendaCachePath(dataDir, cache.domain, cache.day);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(cache)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
  fs.chmodSync(file, 0o600);
  return cache;
}

function withNoticeDefaults(avisos: AgendaNoticeConfig): AgendaNoticeConfig & {
  atrasoMinutos: number;
  repetirMinutos: number;
  limiteRepeticoes: number;
  janelaMinutos: number;
} {
  return {
    ...avisos,
    atrasoMinutos: avisos.atrasoMinutos ?? 5,
    repetirMinutos: avisos.repetirMinutos ?? 5,
    limiteRepeticoes: avisos.limiteRepeticoes ?? 3,
    janelaMinutos: avisos.janelaMinutos ?? 45,
  };
}

function draftOf(event: AgendaCachedEvent, start: string) {
  return {
    eventId: event.id,
    start,
    end: event.end,
    title: event.title,
    when: event.when,
    link: event.link,
    meetCode: event.meetCode,
  };
}

function preStart(job: JobRow): boolean {
  const modo = String(job.payload.modo ?? "antecedencia");
  return modo === "antecedencia" || modo === "restante";
}

function limitsFrom(job: JobRow): AgendaNoticeConfig {
  const numberOf = (key: string, fallback: number) => {
    const value = Number(job.payload[key]);
    return Number.isInteger(value) && value > 0 ? value : fallback;
  };
  return {
    habilitado: true,
    antecedenciasMinutos: [10, 2],
    atrasoMinutos: numberOf("atrasoMinutos", 5),
    repetirMinutos: numberOf("repetirMinutos", 5),
    limiteRepeticoes: Number.isInteger(Number(job.payload.limiteRepeticoes)) ? Number(job.payload.limiteRepeticoes) : 3,
    janelaMinutos: numberOf("janelaMinutos", 45),
  };
}

export interface PreparedNotice {
  id: string;
  phrase: string;
  title: string;
  when: string;
  link: string | null;
  eventId: string;
}

/** Relê a ocorrência e o horário antes de falar. Reserva o job para um processo só. */
export function claimDueAgendaNotice(context: JobContext): PreparedNotice | null {
  const now = context.now();
  const due = listJobsByKind(context.dataDir, AGENDA_NOTICE_KIND)
    .filter((job) => job.state === "pendente" && String(job.payload.domain ?? "") === "imex")
    .filter((job) => {
      const fireAt = Date.parse(String(job.payload.fireAt ?? ""));
      return Number.isFinite(fireAt) && fireAt <= now.getTime();
    })
    .sort((left, right) => String(left.payload.fireAt).localeCompare(String(right.payload.fireAt)));
  for (const job of due) {
    const eventId = String(job.payload.eventId ?? "");
    const start = String(job.payload.start ?? "");
    const occurrence = findOccurrence(context.dataDir, eventId, start);
    if (occurrence && (occurrence.avisosEncerrados || occurrence.participation !== "desconhecida")) {
      cancelPendingTypedJob(context, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo: occurrence.motivo ?? "encerrado" }, true);
      continue;
    }
    const adiado = occurrence?.adiadoAte ? Date.parse(occurrence.adiadoAte) : Number.NaN;
    if (Number.isFinite(adiado) && adiado > now.getTime()) {
      continue;
    }
    const startMs = Date.parse(start);
    if (preStart(job) && Number.isFinite(startMs) && startMs <= now.getTime()) {
      cancelPendingTypedJob(context, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo: "iniciada" }, false);
      continue;
    }
    const phrase = speechForNotice(job.payload, now);
    if (!phrase) {
      cancelPendingTypedJob(context, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo: "sem_frase" }, true);
      continue;
    }
    const until = new Date(now.getTime() + 120_000).toISOString();
    if (!reservePendingJob(context, job.id, AGENDA_NOTICE_KIND, until, process.pid)) {
      continue;
    }
    const link = typeof job.payload.link === "string" && job.payload.link.trim() ? job.payload.link.trim() : null;
    return {
      id: job.id,
      phrase,
      title: String(job.payload.title ?? "reunião"),
      when: String(job.payload.when ?? ""),
      link,
      eventId,
    };
  }
  return null;
}

function dropOtherDays(dataDir: string, domain: string, day: string): void {
  const dir = path.join(dataDir, "agenda");
  if (!fs.existsSync(dir)) {
    return;
  }
  const current = `${domain}-${day}.json`;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith(`${domain}-`) && name.endsWith(".json") && name !== current) {
      fs.rmSync(path.join(dir, name), { force: true });
    }
  }
}
