import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Domain } from "../../domain/constants.js";
import { LIMITS } from "../../domain/constants.js";
import { AppError } from "../../domain/errors.js";
import { civilToday, addCivilDays } from "../../domain/time.js";
import type { YogurtConfig } from "../../infrastructure/config.js";
import { yogurtAccessOff, yogurtSession, type YogurtCall, type YogurtToolResult } from "../../infrastructure/yogurt/client.js";
import { resolveYogurtSocket } from "../../infrastructure/yogurt/paths.js";
import { findRecordByRef, registerRecord, type WorkLogContext } from "../memory/work-log.js";
import { validateRecord } from "../../domain/validate.js";
import {
  NAO_INFORMADO,
  acoesMinhas,
  clockFromMs,
  extrairReuniao,
  type ExtracaoReuniao,
  type ItemExtraido,
  type TranscriptLine,
} from "./extract.js";

export interface YogurtRuntime {
  context: WorkLogContext;
  config: YogurtConfig;
  reader?: YogurtCall;
  env?: NodeJS.ProcessEnv;
}

export interface YogurtMeetingRef {
  id: string;
  title: string;
  start: string | null;
  end: string | null;
  people: string[];
  recording: boolean;
}

export interface YogurtSearchHit {
  meetingId: string;
  title: string;
  start: string | null;
  snippet: string;
}

export interface YogurtBrief {
  id: string;
  title: string;
  start: string | null;
  end: string | null;
  people: string[];
  recording: boolean;
  myNotes: string | null;
  summary: string | null;
  resumoFonte: "yogurt" | "ausente";
  meuNome: string | null;
  extracao: ExtracaoReuniao;
  minhasAcoes: ItemExtraido[];
  linhas: TranscriptLine[];
  processamento: "local";
  inferenciaRemota: false;
}

export interface YogurtStatus {
  habilitado: boolean;
  socket: string;
  acessoMcp: "nao_consultado" | "ligado" | "desligado" | "indisponivel";
  captura: string;
  processamento: string;
  inferenciaRemota: false;
  gravacaoProgramatica: string;
  detalhe: string | null;
  spokenLanguage: string | null;
  transcriptionTiming: string | null;
  summaryTiming: string | null;
  keepAudio: boolean | null;
}

const CAPTURA = "manual no Yogurt; o MOAH não inicia nem para a gravação";
const PROCESSAMENTO = "local no Yogurt; a consulta não envia transcrição a um modelo remoto";
const GRAVACAO =
  "O Yogurt expõe start_recording, pause_recording, resume_recording e stop_recording só com a opção de alterações ligada. O MOAH não chama essas ferramentas.";

export async function yogurtStatus(runtime: YogurtRuntime): Promise<YogurtStatus> {
  const socket = resolveYogurtSocket(runtime.config, runtime.env);
  const base: YogurtStatus = {
    habilitado: runtime.config.habilitado,
    socket,
    acessoMcp: "nao_consultado",
    captura: CAPTURA,
    processamento: PROCESSAMENTO,
    inferenciaRemota: false,
    gravacaoProgramatica: GRAVACAO,
    detalhe: null,
    spokenLanguage: null,
    transcriptionTiming: null,
    summaryTiming: null,
    keepAudio: null,
  };
  if (!runtime.config.habilitado) {
    base.detalhe = "Integração desabilitada. moah yogurt habilitar liga só a consulta.";
    return base;
  }
  try {
    const result = await callTool(runtime, "get_settings", {});
    if (result.isError) {
      base.acessoMcp = yogurtAccessOff(result.text) ? "desligado" : "indisponivel";
      base.detalhe = yogurtAccessOff(result.text)
        ? "O Yogurt está acessível, mas o acesso de aplicativos de IA está desligado. Ligue em Settings → AI apps."
        : "O Yogurt recusou a leitura das configurações.";
      return base;
    }
    const settings = parseObject(result.text);
    base.acessoMcp = "ligado";
    base.spokenLanguage = textOrNull(settings?.spoken_language);
    base.transcriptionTiming = textOrNull(settings?.transcription_timing);
    base.summaryTiming = textOrNull(settings?.summary_timing);
    base.keepAudio = typeof settings?.keep_audio_recordings === "boolean" ? settings.keep_audio_recordings : null;
    return base;
  } catch (error) {
    base.acessoMcp = "indisponivel";
    base.detalhe = error instanceof AppError ? error.message : "O Yogurt não respondeu.";
    return base;
  }
}

export async function listYogurtMeetings(
  runtime: YogurtRuntime,
  query: { from?: string | null; to?: string | null; text?: string | null },
): Promise<YogurtMeetingRef[]> {
  const meetings = await listMeetings(runtime, query.text ?? null);
  return meetings.filter((meeting) => inRange(meeting.start, query.from ?? null, query.to ?? null, runtime.context.timeZone));
}

export async function searchYogurt(runtime: YogurtRuntime, text: string): Promise<YogurtSearchHit[]> {
  const result = await callTool(runtime, "search", { query: text, limit: 20 });
  assertToolOk(result, "A busca no Yogurt não devolveu reuniões.");
  const rows = parseArray(result.text);
  return rows.flatMap((row) => {
    const id = textOrNull(row.meeting_id);
    if (!id) {
      return [];
    }
    return [
      {
        meetingId: id,
        title: textOrNull(row.title) ?? NAO_INFORMADO,
        start: textOrNull(row.start),
        snippet: textOrNull(row.snippet) ?? "",
      },
    ];
  });
}

export async function readYogurtMeeting(runtime: YogurtRuntime, id: string): Promise<YogurtBrief> {
  const [meetingResult, transcriptResult, settingsResult] = await Promise.all([
    callTool(runtime, "get_meeting", { id }),
    callTool(runtime, "get_transcript", { id, format: "lines" }),
    callTool(runtime, "get_settings", {}).catch(
      (): YogurtToolResult => ({ text: "", isError: true }),
    ),
  ]);
  assertToolOk(meetingResult, "A reunião não foi encontrada no Yogurt.");
  assertToolOk(transcriptResult, "A transcrição não foi encontrada no Yogurt.");
  const meeting = parseObject(meetingResult.text);
  if (!meeting || textOrNull(meeting.id) !== id) {
    throw new AppError("O Yogurt não devolveu o identificador pedido.", "unavailable");
  }
  const meuNome = settingsResult.isError ? null : textOrNull(parseObject(settingsResult.text)?.my_name);
  const linhas = parseLines(transcriptResult.text);
  const extracao = extrairReuniao(linhas, meuNome);
  const summary = textOrNull(meeting.summary);
  return {
    id,
    title: textOrNull(meeting.title) ?? NAO_INFORMADO,
    start: textOrNull(meeting.start),
    end: textOrNull(meeting.end),
    people: stringArray(meeting.people),
    recording: meeting.recording === true,
    myNotes: textOrNull(meeting.myNotes),
    summary,
    resumoFonte: summary ? "yogurt" : "ausente",
    meuNome,
    extracao,
    minhasAcoes: acoesMinhas(extracao.acoes, meuNome),
    linhas,
    processamento: "local",
    inferenciaRemota: false,
  };
}

export async function registerYogurtAction(
  runtime: YogurtRuntime,
  input: { id: string; indice: number; domain: Domain },
): Promise<{ id: string; duplicate: boolean; domain: Domain }> {
  if (!Number.isInteger(input.indice) || input.indice < 1) {
    throw new AppError("Informe o índice da ação, começando em 1.", "validation");
  }
  const brief = await readYogurtMeeting(runtime, input.id);
  const action = brief.extracao.acoes[input.indice - 1];
  if (!action) {
    throw new AppError("Não há ação nesse índice. A lista atual está na consulta da reunião.", "validation");
  }
  const ref = actionRef(brief.id, action.texto);
  const existing = findRecordByRef(runtime.context, ref);
  if (existing) {
    return { id: existing.id, duplicate: true, domain: existing.domain };
  }
  const saved = registerRecord(
    runtime.context,
    validateRecord({
      type: "reuniao",
      domain: input.domain,
      project: null,
      text: recordText(brief, input.indice, action.texto),
      origin: null,
      agent: null,
      occurredAt: brief.start ?? runtime.context.now().toISOString(),
      nextStep: null,
      decisions: [],
      actions: [
        {
          description: action.texto,
          owner: action.responsavel === NAO_INFORMADO ? null : action.responsavel,
          dueOn: /^\d{4}-\d{2}-\d{2}$/.test(action.prazo) ? action.prazo : null,
        },
      ],
      refs: [ref],
    }),
  );
  return { id: saved.id, duplicate: false, domain: saved.domain };
}

export type MeetingChoice =
  | { kind: "one"; meeting: YogurtMeetingRef }
  | { kind: "many"; meetings: YogurtMeetingRef[] }
  | { kind: "none" };

export async function chooseMeeting(
  runtime: YogurtRuntime,
  selector: { kind: "id"; id: string } | { kind: "latest" } | { kind: "day"; date: string; text: string | null } | { kind: "search"; text: string },
): Promise<MeetingChoice> {
  if (selector.kind === "id") {
    return {
      kind: "one",
      meeting: { id: selector.id, title: NAO_INFORMADO, start: null, end: null, people: [], recording: false },
    };
  }
  if (selector.kind === "latest") {
    const meetings = (await listMeetings(runtime, null)).filter((meeting) => meeting.start);
    meetings.sort((left, right) => String(right.start).localeCompare(String(left.start)));
    const meeting = meetings[0];
    return meeting ? { kind: "one", meeting } : { kind: "none" };
  }
  if (selector.kind === "day") {
    const meetings = (await listYogurtMeetings(runtime, { from: selector.date, to: selector.date, text: selector.text })).filter(
      (meeting) => !selector.text || includesText(meeting, selector.text),
    );
    return choiceOf(meetings);
  }
  const hits = await searchYogurt(runtime, selector.text);
  const unique = new Map<string, YogurtMeetingRef>();
  for (const hit of hits) {
    unique.set(hit.meetingId, {
      id: hit.meetingId,
      title: hit.title,
      start: hit.start,
      end: null,
      people: [],
      recording: false,
    });
  }
  return choiceOf([...unique.values()]);
}

export function civilDay(iso: string | null, timeZone: string): string | null {
  if (!iso) {
    return null;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  return parts;
}

export function localClock(iso: string | null, timeZone: string): string {
  if (!iso) {
    return NAO_INFORMADO;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return NAO_INFORMADO;
  }
  return new Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

export function yesterday(timeZone: string, now: Date): string {
  return addCivilDays(civilToday(timeZone, now), -1);
}

export function actionRef(meetingId: string, description: string): string {
  const digest = createHash("sha256").update(description.trim().toLowerCase()).digest("hex").slice(0, 16);
  return `yogurt:${meetingId}:acao:${digest}`;
}

async function listMeetings(runtime: YogurtRuntime, text: string | null): Promise<YogurtMeetingRef[]> {
  const collected: YogurtMeetingRef[] = [];
  let before: string | undefined;
  for (let page = 0; page < 5; page += 1) {
    const args: Record<string, unknown> = { limit: 100 };
    if (text) {
      args.query = text;
    }
    if (before) {
      args.before = before;
    }
    const result = await callTool(runtime, "list_meetings", args);
    assertToolOk(result, "O Yogurt não listou reuniões.");
    const pageRows = parseArray(result.text).flatMap(parseMeeting);
    collected.push(...pageRows);
    const last = pageRows.at(-1)?.start;
    if (pageRows.length < 100 || !last || last === before) {
      break;
    }
    before = last;
  }
  return collected;
}

async function callTool(runtime: YogurtRuntime, name: string, args: Record<string, unknown>): Promise<YogurtToolResult> {
  if (!runtime.config.habilitado && !runtime.reader) {
    throw new AppError("A integração com o Yogurt está desabilitada. Use moah yogurt habilitar.", "unavailable");
  }
  if (runtime.reader) {
    return runtime.reader(name, args);
  }
  if (!runtime.config.habilitado) {
    throw new AppError("A integração com o Yogurt está desabilitada. Use moah yogurt habilitar.", "unavailable");
  }
  return yogurtSession(resolveYogurtSocket(runtime.config, runtime.env), runtime.config.timeoutMs, (call) => call(name, args));
}

function assertToolOk(result: YogurtToolResult, fallback: string): void {
  if (!result.isError) {
    return;
  }
  if (yogurtAccessOff(result.text)) {
    throw new AppError(
      "O Yogurt recusou a leitura. Ligue o acesso em Settings → AI apps. O MOAH não pede a permissão de alterações.",
      "unavailable",
    );
  }
  throw new AppError(fallback, "unavailable");
}

function parseMeeting(row: Record<string, unknown>): YogurtMeetingRef[] {
  const id = textOrNull(row.id);
  if (!id) {
    return [];
  }
  return [
    {
      id,
      title: textOrNull(row.title) ?? NAO_INFORMADO,
      start: textOrNull(row.start),
      end: textOrNull(row.end),
      people: stringArray(row.people),
      recording: row.recording === true,
    },
  ];
}

function parseLines(text: string): TranscriptLine[] {
  const rows = parseArray(text);
  return rows.map((row) => ({
    startMs: numberOrNull(row.start_ms),
    endMs: numberOrNull(row.end_ms),
    speaker: textOrNull(row.speaker),
    isMe: row.is_me === true,
    text: textOrNull(row.text) ?? "",
  }));
}

function inRange(start: string | null, from: string | null, to: string | null, timeZone: string): boolean {
  if (!from && !to) {
    return true;
  }
  const day = civilDay(start, timeZone);
  if (!day) {
    return false;
  }
  if (from && day < from) {
    return false;
  }
  if (to && day > to) {
    return false;
  }
  return true;
}

function includesText(meeting: YogurtMeetingRef, text: string): boolean {
  const needle = normalize(text);
  return normalize(meeting.title).includes(needle) || meeting.people.some((person) => normalize(person).includes(needle));
}

function choiceOf(meetings: YogurtMeetingRef[]): MeetingChoice {
  const first = meetings[0];
  if (!first) {
    return { kind: "none" };
  }
  if (meetings.length === 1) {
    return { kind: "one", meeting: first };
  }
  return { kind: "many", meetings };
}

function recordText(brief: YogurtBrief, indice: number, description: string): string {
  const title = brief.title.slice(0, 120);
  const text = `Proposta aceita da reunião Yogurt ${brief.id} (${title}). Ação ${indice}: ${description}`;
  return text.slice(0, LIMITS.text);
}

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

function parseArray(text: string): Array<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
  } catch {
    return [];
  }
}

function textOrNull(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim());
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalize(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

export function writeTranscriptFile(filePath: string, brief: YogurtBrief): void {
  const resolved = path.resolve(filePath);
  if (!path.isAbsolute(filePath)) {
    throw new AppError("Informe um caminho absoluto para a transcrição.", "validation");
  }
  const repo = path.resolve(process.cwd());
  const relative = path.relative(repo, resolved);
  if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
    throw new AppError("A transcrição não pode ser gravada dentro do repositório.", "validation");
  }
  const body = brief.linhas
    .map((line) => {
      const mark = clockFromMs(line.startMs) ?? NAO_INFORMADO;
      const speaker = line.speaker ?? NAO_INFORMADO;
      return `[${mark}] ${speaker}: ${line.text}`;
    })
    .join("\n");
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${body}\n`);
}
