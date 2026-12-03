import fs from "node:fs";
import path from "node:path";
import { DEFAULT_TIMEZONE, isDomain, type Domain } from "../domain/constants.js";
import { AppError } from "../domain/errors.js";
import { assertValidTimeZone } from "../domain/time.js";
import { parseLlmConfig, type LlmSettings } from "./llm/settings.js";

export interface StorageConfig {
  volume: { mount: string; uuid: string | null; label: string | null } | null;
  documentsDir: string | null;
  derivedDir: string | null;
  backupDir: string | null;
}

export interface AgendaNoticeConfig {
  habilitado: boolean;
  antecedenciasMinutos: number[];
  /** Minutos depois do início para perguntar se já entrou. Omissão: 5. */
  atrasoMinutos?: number;
  /** Intervalo dos avisos sem resposta, em minutos. Omissão: 5. */
  repetirMinutos?: number;
  /** Quantos avisos sem resposta depois do atraso. Omissão: 3. */
  limiteRepeticoes?: number;
  /** Duração usada quando o evento não traz o fim. Omissão: 45. */
  janelaMinutos?: number;
}

export interface AgendaConfig {
  quietStart: string;
  quietEnd: string;
  avisos: AgendaNoticeConfig;
}

export const VOICE_SYNTHESIS = ["espeak", "faber", "cadu", "jeff", "edresson", "tugao"] as const;

export type VoiceSynthesis = (typeof VOICE_SYNTHESIS)[number];

export interface VoiceConfig {
  sintese: VoiceSynthesis;
  /** Trecho do nome do dispositivo de saída. Omissão: o sink padrão do PipeWire. */
  saida: string | null;
}

export interface GoogleConfig {
  clientId: string | null;
  clientSecret: string | null;
  calendarios: Partial<Record<Domain, string>>;
}

export interface YogurtConfig {
  habilitado: boolean;
  socket: string | null;
  timeoutMs: number;
}

export interface ReviewConfig {
  comando: string;
  workspace: string | null;
  timeoutMs: number;
}

export interface AppConfig {
  timezone: string;
  llm: Partial<LlmSettings>;
  storage: StorageConfig;
  agenda: AgendaConfig;
  voz: VoiceConfig;
  google: GoogleConfig;
  yogurt: YogurtConfig;
  review: ReviewConfig;
}

export function loadConfig(configDir: string): AppConfig {
  const file = path.join(configDir, "config.json");
  if (!fs.existsSync(file)) {
    return {
      timezone: DEFAULT_TIMEZONE,
      llm: {},
      storage: emptyStorage(),
      agenda: defaultAgenda(),
      voz: defaultVoice(),
      google: defaultGoogle(),
      yogurt: defaultYogurt(),
      review: defaultReview(),
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  } catch {
    throw new AppError(`Configuração inválida em ${file}. Use JSON com timezone e, se quiser, llm.`, "validation");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new AppError(`Configuração inválida em ${file}. O conteúdo deve ser um objeto.`, "validation");
  }
  const record = parsed as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (
      key !== "timezone" &&
      key !== "llm" &&
      key !== "storage" &&
      key !== "agenda" &&
      key !== "voz" &&
      key !== "google" &&
      key !== "yogurt" &&
      key !== "review"
    ) {
      throw new AppError(`Chave de configuração desconhecida: ${key}.`, "validation");
    }
  }
  const timezone = record.timezone ?? DEFAULT_TIMEZONE;
  if (typeof timezone !== "string" || timezone.trim() === "") {
    throw new AppError("timezone deve ser um nome IANA, por exemplo America/Sao_Paulo.", "validation");
  }
  assertValidTimeZone(timezone.trim());
  const llm = record.llm === undefined ? {} : parseLlmConfig(record.llm);
  return {
    timezone: timezone.trim(),
    llm,
    storage: parseStorage(record.storage),
    agenda: parseAgenda(record.agenda),
    voz: parseVoice(record.voz),
    google: parseGoogle(record.google),
    yogurt: parseYogurt(record.yogurt),
    review: parseReview(record.review),
  };
}

export function defaultReview(): ReviewConfig {
  return { comando: "cursor", workspace: null, timeoutMs: 900_000 };
}

export function resolveReviewSettings(
  review: ReviewConfig,
  env: NodeJS.ProcessEnv,
): ReviewConfig {
  const comando = env.MOAH_REVIEW_COMANDO ?? review.comando;
  if (comando.trim() === "" || /\s/.test(comando)) {
    throw new AppError("MOAH_REVIEW_COMANDO deve ser um comando sem espaços.", "validation");
  }
  const workspaceEnv = env.MOAH_REVIEW_WORKSPACE;
  const workspace = workspaceEnv === undefined ? review.workspace : workspaceEnv;
  if (workspace !== null && !workspace.startsWith("/")) {
    throw new AppError("MOAH_REVIEW_WORKSPACE deve ser um caminho absoluto.", "validation");
  }
  const timeoutEnv = env.MOAH_REVIEW_TIMEOUT_MS;
  if (timeoutEnv === undefined) {
    return { comando, workspace, timeoutMs: review.timeoutMs };
  }
  if (!/^\d+$/.test(timeoutEnv)) {
    throw new AppError("MOAH_REVIEW_TIMEOUT_MS deve ser um inteiro em milissegundos.", "validation");
  }
  const timeoutMs = Number(timeoutEnv);
  if (timeoutMs < 50 || timeoutMs > 3_600_000) {
    throw new AppError("MOAH_REVIEW_TIMEOUT_MS fica entre 50 e 3600000.", "validation");
  }
  return { comando, workspace, timeoutMs };
}

export function defaultYogurt(): YogurtConfig {
  return { habilitado: false, socket: null, timeoutMs: 15_000 };
}

export function writeYogurtConfig(configDir: string, yogurt: YogurtConfig): void {
  const file = path.join(configDir, "config.json");
  const current = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>) : {};
  if (typeof current !== "object" || current === null || Array.isArray(current)) {
    throw new AppError(`Configuração inválida em ${file}.`, "validation");
  }
  current.yogurt = {
    habilitado: yogurt.habilitado,
    socket: yogurt.socket,
    timeoutMs: yogurt.timeoutMs,
  };
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`);
}

function parseYogurt(value: unknown): YogurtConfig {
  if (value === undefined) {
    return defaultYogurt();
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AppError("yogurt deve ser um objeto.", "validation");
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== "habilitado" && key !== "socket" && key !== "timeoutMs") {
      throw new AppError(`Chave de yogurt desconhecida: ${key}.`, "validation");
    }
  }
  if (typeof record.habilitado !== "boolean") {
    throw new AppError("yogurt.habilitado deve ser true ou false.", "validation");
  }
  const socket = record.socket === undefined || record.socket === null ? null : record.socket;
  if (socket !== null && (typeof socket !== "string" || !socket.startsWith("/"))) {
    throw new AppError("yogurt.socket deve ser um caminho absoluto ou null.", "validation");
  }
  const timeoutMs = record.timeoutMs === undefined ? 15_000 : record.timeoutMs;
  if (typeof timeoutMs !== "number" || !Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 120_000) {
    throw new AppError("yogurt.timeoutMs deve ser um inteiro entre 1000 e 120000.", "validation");
  }
  return { habilitado: record.habilitado, socket, timeoutMs };
}

function parseReview(value: unknown): ReviewConfig {
  if (value === undefined) {
    return defaultReview();
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AppError("review deve ser um objeto.", "validation");
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== "comando" && key !== "workspace" && key !== "timeoutMs") {
      throw new AppError(`Chave de review desconhecida: ${key}.`, "validation");
    }
  }
  const comando = record.comando === undefined ? "cursor" : record.comando;
  if (typeof comando !== "string" || comando.trim() === "" || /\s/.test(comando)) {
    throw new AppError("review.comando deve ser um comando sem espaços.", "validation");
  }
  const workspace = record.workspace === undefined || record.workspace === null ? null : record.workspace;
  if (workspace !== null && (typeof workspace !== "string" || !workspace.startsWith("/"))) {
    throw new AppError("review.workspace deve ser um caminho absoluto ou null.", "validation");
  }
  const timeoutMs = record.timeoutMs === undefined ? 900_000 : record.timeoutMs;
  if (typeof timeoutMs !== "number" || !Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 3_600_000) {
    throw new AppError("review.timeoutMs deve ser um inteiro entre 1000 e 3600000.", "validation");
  }
  return { comando, workspace, timeoutMs };
}

function emptyStorage(): StorageConfig {
  return { volume: null, documentsDir: null, derivedDir: null, backupDir: null };
}

function defaultAgenda(): AgendaConfig {
  return { quietStart: "22:00", quietEnd: "07:00", avisos: defaultNotices() };
}

function defaultNotices(): AgendaNoticeConfig {
  return {
    habilitado: true,
    antecedenciasMinutos: [10, 2],
    atrasoMinutos: 5,
    repetirMinutos: 5,
    limiteRepeticoes: 3,
    janelaMinutos: 45,
  };
}

function defaultVoice(): VoiceConfig {
  return { sintese: "faber", saida: null };
}

function defaultGoogle(): GoogleConfig {
  return { clientId: null, clientSecret: null, calendarios: { pessoal: "primary", imex: "primary" } };
}

function parseGoogle(value: unknown): GoogleConfig {
  if (value === undefined) {
    return defaultGoogle();
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AppError("google deve ser um objeto.", "validation");
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== "clientId" && key !== "clientSecret" && key !== "calendarios") {
      throw new AppError(`Chave de google desconhecida: ${key}.`, "validation");
    }
  }
  const clientId = optionalText(record.clientId, "google.clientId");
  const clientSecret = optionalText(record.clientSecret, "google.clientSecret");
  return { clientId, clientSecret, calendarios: parseCalendars(record.calendarios) };
}

function optionalText(value: unknown, name: string): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (typeof value !== "string" || !value.trim()) {
    throw new AppError(`${name} deve ser um texto.`, "validation");
  }
  return value.trim();
}

function parseCalendars(value: unknown): Partial<Record<Domain, string>> {
  if (value === undefined) {
    return { pessoal: "primary", imex: "primary" };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AppError("google.calendarios deve ser um objeto.", "validation");
  }
  const record = value as Record<string, unknown>;
  const calendarios: Partial<Record<Domain, string>> = {};
  for (const [key, calendarId] of Object.entries(record)) {
    if (!isDomain(key)) {
      throw new AppError(`Domínio de calendário desconhecido: ${key}.`, "validation");
    }
    if (typeof calendarId !== "string" || !calendarId.trim()) {
      throw new AppError(`google.calendarios.${key} deve ser o id do calendário.`, "validation");
    }
    calendarios[key] = calendarId.trim();
  }
  calendarios.pessoal ??= "primary";
  calendarios.imex ??= "primary";
  return calendarios;
}

function parseVoice(value: unknown): VoiceConfig {
  if (value === undefined) {
    return defaultVoice();
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AppError("voz deve ser um objeto.", "validation");
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== "sintese" && key !== "saida") {
      throw new AppError(`Chave de voz desconhecida: ${key}.`, "validation");
    }
  }
  const sintese = record.sintese ?? "faber";
  if (typeof sintese !== "string" || !VOICE_SYNTHESIS.includes(sintese as VoiceSynthesis)) {
    throw new AppError("voz.sintese deve ser espeak, faber, cadu, jeff, edresson ou tugao.", "validation");
  }
  const saida = record.saida === undefined || record.saida === null ? null : record.saida;
  if (saida !== null && (typeof saida !== "string" || saida.trim() === "")) {
    throw new AppError("voz.saida deve ser um trecho do nome do dispositivo.", "validation");
  }
  if (typeof saida === "string" && /^\d+$/.test(saida.trim())) {
    throw new AppError("voz.saida usa o nome do dispositivo. O id numérico muda e não entra na configuração.", "validation");
  }
  return { sintese: sintese as VoiceSynthesis, saida: typeof saida === "string" ? saida.trim() : null };
}

function parseStorage(value: unknown): StorageConfig {
  if (value === undefined) {
    return emptyStorage();
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AppError("storage deve ser um objeto.", "validation");
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== "volume" && key !== "documentsDir" && key !== "derivedDir" && key !== "backupDir") {
      throw new AppError(`Chave de storage desconhecida: ${key}.`, "validation");
    }
  }
  return {
    volume: parseVolume(record.volume),
    documentsDir: optionalAbsolute(record.documentsDir, "documentsDir"),
    derivedDir: optionalAbsolute(record.derivedDir, "derivedDir"),
    backupDir: optionalAbsolute(record.backupDir, "backupDir"),
  };
}

function parseVolume(value: unknown): StorageConfig["volume"] {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new AppError("storage.volume deve ser um objeto.", "validation");
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== "mount" && key !== "uuid" && key !== "label") {
      throw new AppError(`Chave de volume desconhecida: ${key}.`, "validation");
    }
  }
  if (typeof record.mount !== "string" || !record.mount.startsWith("/")) {
    throw new AppError("storage.volume.mount deve ser um caminho absoluto.", "validation");
  }
  const uuid = record.uuid === undefined || record.uuid === null ? null : record.uuid;
  if (uuid !== null && (typeof uuid !== "string" || !/^[0-9A-Fa-f-]{8,}$/.test(uuid))) {
    throw new AppError("storage.volume.uuid inválido.", "validation");
  }
  const label = record.label === undefined || record.label === null ? null : record.label;
  if (label !== null && (typeof label !== "string" || label.trim() === "")) {
    throw new AppError("storage.volume.label inválido.", "validation");
  }
  return { mount: record.mount, uuid, label: typeof label === "string" ? label.trim() : null };
}

function optionalAbsolute(value: unknown, name: string): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string" || !value.startsWith("/")) {
    throw new AppError(`${name} deve ser um caminho absoluto.`, "validation");
  }
  return value;
}

function parseAgenda(value: unknown): AgendaConfig {
  if (value === undefined) {
    return defaultAgenda();
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AppError("agenda deve ser um objeto.", "validation");
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== "quietStart" && key !== "quietEnd" && key !== "avisos") {
      throw new AppError(`Chave de agenda desconhecida: ${key}.`, "validation");
    }
  }
  return {
    quietStart: clock(record.quietStart, "quietStart"),
    quietEnd: clock(record.quietEnd, "quietEnd"),
    avisos: parseNotices(record.avisos),
  };
}

function parseNotices(value: unknown): AgendaNoticeConfig {
  if (value === undefined) {
    return defaultNotices();
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AppError("agenda.avisos deve ser um objeto.", "validation");
  }
  const record = value as Record<string, unknown>;
  const conhecidas = new Set([
    "habilitado",
    "antecedenciasMinutos",
    "atrasoMinutos",
    "repetirMinutos",
    "limiteRepeticoes",
    "janelaMinutos",
  ]);
  for (const key of Object.keys(record)) {
    if (!conhecidas.has(key)) {
      throw new AppError(`Chave de agenda.avisos desconhecida: ${key}.`, "validation");
    }
  }
  const habilitado = record.habilitado === undefined ? true : record.habilitado;
  if (typeof habilitado !== "boolean") {
    throw new AppError("agenda.avisos.habilitado deve ser true ou false.", "validation");
  }
  const minutos = record.antecedenciasMinutos === undefined ? [10, 2] : record.antecedenciasMinutos;
  if (!Array.isArray(minutos) || minutos.length < 1 || minutos.length > 4) {
    throw new AppError("agenda.avisos.antecedenciasMinutos deve ter de 1 a 4 minutos.", "validation");
  }
  const vistos = new Set<number>();
  for (const item of minutos) {
    if (!Number.isInteger(item) || item < 1 || item > 24 * 60) {
      throw new AppError("agenda.avisos.antecedenciasMinutos aceita minutos inteiros entre 1 e 1440.", "validation");
    }
    if (vistos.has(item)) {
      throw new AppError("agenda.avisos.antecedenciasMinutos não repete o mesmo minuto.", "validation");
    }
    vistos.add(item);
  }
  return {
    habilitado,
    antecedenciasMinutos: minutos as number[],
    atrasoMinutos: minuteField(record.atrasoMinutos, "atrasoMinutos", 5),
    repetirMinutos: minuteField(record.repetirMinutos, "repetirMinutos", 5),
    limiteRepeticoes: countField(record.limiteRepeticoes, 3),
    janelaMinutos: minuteField(record.janelaMinutos, "janelaMinutos", 45),
  };
}

function minuteField(value: unknown, name: string, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 24 * 60) {
    throw new AppError(`agenda.avisos.${name} aceita minutos inteiros entre 1 e 1440.`, "validation");
  }
  return value as number;
}

function countField(value: unknown, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 20) {
    throw new AppError("agenda.avisos.limiteRepeticoes aceita um inteiro de 0 a 20.", "validation");
  }
  return value as number;
}

function clock(value: unknown, name: string): string {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new AppError(`${name} deve ser HH:mm.`, "validation");
  }
  return value;
}
