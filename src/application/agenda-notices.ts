/** Avisos proativos da agenda Imex. A consulta é horária; a fala usa a fila local. */

import fs from "node:fs";
import path from "node:path";
import type { Domain } from "../domain/constants.js";
import { civilToday } from "../domain/time.js";
import type { AgendaNoticeConfig, GoogleConfig } from "../infrastructure/config.js";
import { listEvents, type CalendarEvent } from "../infrastructure/google/calendar.js";
import { accessToken, googleAccountDomain, readTokens } from "../infrastructure/google/oauth.js";
import { civilDayUtcRange } from "./agenda-time.js";
import {
  AGENDA_NOTICE_KIND,
  cancelPendingTypedJob,
  concludePendingTypedJob,
  enqueueJob,
  listJobsByKind,
  replacePendingJobPayload,
  type JobContext,
  type JobRow,
  type JobState,
} from "./jobs.js";

export const AGENDA_REFRESH_MS = 60 * 60 * 1000;
export const AGENDA_RETRY_MS = 5 * 60 * 1000;

export interface AgendaCachedEvent {
  id: string;
  title: string;
  start: string | null;
  allDay: boolean;
}

interface AgendaDayCache {
  versao: 1;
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
}): Promise<AgendaSyncResult> {
  if (input.domain !== "imex") {
    return inactive(input.domain, false);
  }
  const jobs: JobContext = { dataDir: input.dataDir, now: () => input.now };
  const day = civilToday(input.timeZone, input.now);
  if (!input.avisos.habilitado) {
    cancelPending(jobs, input.domain, () => true, "desligado", true);
    return { ...inactive(input.domain, false), dia: day, habilitado: false };
  }
  dropOtherDays(input.dataDir, input.domain, day);
  cancelPending(jobs, input.domain, (job) => String(job.payload.day ?? "") !== day, "ausente", true);
  const cache = readCache(input.dataDir, input.domain, day);
  const due = shouldConsult(cache, input.now.getTime());
  if (!due && cache) {
    if (!cache.semDados) {
      reconcile(jobs, input.domain, day, cache.events, input.avisos.antecedenciasMinutos, input.now);
    }
    return resultOf(input.dataDir, input.domain, day, cache, input.now, false, false, false);
  }
  const loaded = await loadToday(input, day);
  if (loaded.ok) {
    const fresh = writeCache({
      versao: 1,
      domain: "imex",
      day,
      timeZone: input.timeZone,
      fetchedAt: input.now.toISOString(),
      attemptedAt: input.now.toISOString(),
      stale: false,
      semDados: false,
      events: loaded.events,
    }, input.dataDir);
    reconcile(jobs, input.domain, day, fresh.events, input.avisos.antecedenciasMinutos, input.now);
    return resultOf(input.dataDir, input.domain, day, fresh, input.now, true, false, cache?.stale === true);
  }
  const previous = cache && !cache.semDados ? cache : null;
  const stale = writeCache(
    {
      versao: 1,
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
    reconcile(jobs, input.domain, day, previous.events, input.avisos.antecedenciasMinutos, input.now);
  }
  return resultOf(input.dataDir, input.domain, day, stale, input.now, true, previous ? !previous.stale : true, false);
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
    const junto = closeEvent(context, current, (job) => job.id !== id, "iniciada", false);
    return { changed, state: changed ? "cancelada" : current.state, junto };
  }
  const changed = concludePendingTypedJob(
    context,
    id,
    AGENDA_NOTICE_KIND,
    "concluida",
    { entregue: true, falado: true },
    null,
  );
  const agora = context.now().getTime();
  const junto = closeDeliveredTogether(context, current, agora);
  return { changed, state: changed ? "concluida" : current.state, junto };
}

function closeDeliveredTogether(context: JobContext, current: JobRow, agora: number): number {
  let junto = 0;
  for (const job of pendingSameEvent(context.dataDir, current)) {
    if (job.id === current.id) {
      continue;
    }
    const fireAt = Date.parse(String(job.payload.fireAt ?? ""));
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
): Promise<{ ok: true; events: AgendaCachedEvent[] } | { ok: false }> {
  const calendarId = input.google.calendarios.imex;
  const account = googleAccountDomain("imex");
  if (!calendarId || !account || !input.google.clientId || !readTokens(input.dataDir, account)) {
    return { ok: false };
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
  } catch {
    return { ok: false };
  }
}

function reconcile(
  jobs: JobContext,
  domain: Domain,
  day: string,
  events: AgendaCachedEvent[],
  leads: number[],
  now: Date,
): void {
  const history = listJobsByKind(jobs.dataDir, AGENDA_NOTICE_KIND).filter((job) => String(job.payload.domain ?? "") === domain);
  const desired = new Set<string>();
  for (const event of events) {
    if (!event.id) {
      continue;
    }
    const startMs = event.start ? Date.parse(event.start) : Number.NaN;
    const pendingEvent = history.filter((job) => job.state === "pendente" && String(job.payload.eventId ?? "") === event.id);
    if (event.allDay || !Number.isFinite(startMs) || startMs <= now.getTime()) {
      const motivo = Number.isFinite(startMs) && startMs <= now.getTime() ? "iniciada" : "ausente";
      const releaseKey = motivo !== "iniciada";
      for (const job of pendingEvent) {
        cancelPendingTypedJob(jobs, job.id, AGENDA_NOTICE_KIND, { descartado: true, motivo }, releaseKey);
      }
      continue;
    }
    const start = new Date(startMs).toISOString();
    const plans = planNotices(event, start, startMs, leads, now, history);
    for (const plan of plans) {
      desired.add(plan.key);
      ensureNotice(jobs, domain, day, event, start, plan);
    }
    for (const job of pendingEvent) {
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
    if (!live.has(eventId) || (job.idempotencyKey && !desired.has(job.idempotencyKey))) {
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

interface NoticePlan {
  key: string;
  modo: "restante" | "antecedencia";
  lead: number | null;
  fireAt: string;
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
): void {
  const existing = listJobsByKind(jobs.dataDir, AGENDA_NOTICE_KIND).find((job) => job.idempotencyKey === plan.key);
  const payload = {
    domain,
    eventId: event.id,
    title: event.title,
    start,
    day,
    modo: plan.modo,
    antecedenciaMinutos: plan.lead,
    fireAt: plan.fireAt,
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

function noticeKey(eventId: string, start: string, modo: "restante" | "antecedencia", lead: number | null): string {
  if (modo === "restante") {
    return `${AGENDA_NOTICE_KIND}:imex:${eventId}:restante:${start}`;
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
  };
}

function toCached(event: CalendarEvent): AgendaCachedEvent {
  return { id: event.id, title: event.title, start: event.start, allDay: event.allDay };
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
    if (parsed.versao !== 1 || parsed.domain !== domain || parsed.day !== day || !Array.isArray(parsed.events)) {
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
