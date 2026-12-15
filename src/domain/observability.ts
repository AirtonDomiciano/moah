import { randomBytes, randomUUID } from "node:crypto";

/** Categorias técnicas já usadas pela voz e pelo provedor. `outro` cobre valor fora da lista. */
export const TELEMETRY_CATEGORIES = [
  "conexao",
  "timeout",
  "autenticacao",
  "http",
  "contrato_invalido",
  "resposta_invalida",
  "modelo_indisponivel",
  "configuracao_invalida",
  "falha_inferencia",
  "cancelado",
  "clima_indisponivel",
  "sobreposicao_ambiente",
  "indisponivel",
  "desconhecido",
  "falha",
  "outro",
] as const;

export const TELEMETRY_EVENTS = [
  "voice.session",
  "voice.ready",
  "voice.microphone",
  "voice.wake",
  "voice.turn",
  "voice.shutdown",
  "audio.capture",
  "audio.silence",
  "voice.dispatch",
  "speech.transcribe",
  "speech.normalize",
  "speech.synthesize",
  "speech.playback",
  "dialogue.interpreted",
  "llm.inference",
  "llm.fallback",
  "context.resolve",
  "tool.authorize",
  "tool.execute",
  "agent.execute",
  "agent.duplicate",
  "response.compose",
  "observability.probe",
] as const;

const COMPONENTS = ["voice", "llm", "dialogue", "tool", "agent", "cli"] as const;
const LEVELS = ["debug", "info", "warn", "error"] as const;
const STATUSES = ["success", "error", "rejected", "blocked", "cancelled", "unavailable", "duplicate", "ignored"] as const;
const DECISIONS = [
  "comando", "clima", "escuta", "resposta", "esclarecer", "negada", "pedido", "falha", "review",
  "encerrar", "limitacao", "explicar_falha", "degradado", "indisponivel", "autorizar", "contexto", "explicar",
] as const;
const TOOLS = [
  "review_us", "consultar_pendencias", "consultar_agenda", "consultar_checkpoint", "consultar_resumo",
  "consultar_reuniao", "yogurt", "lembrete", "relogio", "clima", "memoria",
] as const;
const AGENTS = ["cursor", "agenda", "lembretes", "memoria", "clima", "yogurt"] as const;
const ORIGINS = ["modelo", "deterministico"] as const;
const RESULTS = ["accepted", "rejected", "success", "error", "silence", "greeting", "reply", "padrao", "jbl", "camera"] as const;
const STAGES = [
  "capture", "transcribe", "interpret", "execute", "synthesize", "wake", "silence", "total",
  "readiness", "microphone", "greeting", "playback", "normalize",
] as const;
const DOMAINS = ["pessoal", "imex", "aluai"] as const;
const PROVIDERS = ["simulator", "openai-compatible"] as const;
const CONTEXTS = ["selecionado", "ausente", "erro", "nenhum"] as const;
const LEVEL_RANK: Record<(typeof LEVELS)[number], number> = { debug: 10, info: 20, warn: 30, error: 40 };

const MODEL_TOKEN = /^[A-Za-z0-9._:+-]{1,64}$/;
const TRACE_ID = /^[0-9a-f]{32}$/;
const SPAN_ID = /^[0-9a-f]{16}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SERVICE_NAME = /^[a-z0-9_-]{1,32}$/;

export type TelemetryLevel = (typeof LEVELS)[number];
export type TelemetryComponent = (typeof COMPONENTS)[number];

/** Evento já limitado à lista de atributos permitidos. Sem texto de conversa. */
export interface TelemetryEvent {
  timestamp: string;
  level: TelemetryLevel;
  service: string;
  component: TelemetryComponent;
  event: (typeof TELEMETRY_EVENTS)[number];
  sessionId: string;
  turnId: string;
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  executionId: string | null;
  durationMs: number | null;
  provider: string | null;
  model: string | null;
  intent: string | null;
  domain: string | null;
  decision: string | null;
  status: string | null;
  category: string | null;
  codigoTransporte: number | null;
  tool: string | null;
  agent: string | null;
  stage: string | null;
  result: string | null;
  origin: string | null;
  fallback: boolean;
  clarification: boolean;
  confirmation: boolean;
  synthetic: boolean;
  attempt: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  tokensPerSecond: number | null;
  context: string | null;
}

export interface TelemetryInput {
  component: TelemetryComponent;
  event: string;
  level?: TelemetryLevel;
  sessionId?: string | null;
  turnId?: string | null;
  traceId?: string | null;
  spanId?: string | null;
  parentSpanId?: string | null;
  executionId?: string | null;
  durationMs?: number | null;
  provider?: string | null;
  model?: string | null;
  intent?: string | null;
  domain?: string | null;
  decision?: string | null;
  status?: string | null;
  category?: string | null;
  codigoTransporte?: number | null;
  tool?: string | null;
  agent?: string | null;
  stage?: string | null;
  result?: string | null;
  origin?: string | null;
  fallback?: boolean;
  clarification?: boolean;
  confirmation?: boolean;
  synthetic?: boolean;
  attempt?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  tokensPerSecond?: number | null;
  context?: string | null;
}

export interface Correlation {
  sessionId: string;
  turnId: string;
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
}

type Listener = (event: TelemetryEvent) => void;

let active = false;
let listener: Listener = () => undefined;
let current: Correlation | null = null;
let serviceName = "moah";
let minimumLevel: TelemetryLevel = "info";
let debug = false;
let syntheticDefault = false;

export function telemetryActive(): boolean {
  return active;
}

export function configureTelemetry(options: {
  serviceName?: string;
  logLevel?: string;
  debug?: boolean;
  synthetic?: boolean;
}): void {
  serviceName = options.serviceName && SERVICE_NAME.test(options.serviceName) ? options.serviceName : "moah";
  debug = options.debug === true;
  minimumLevel = debug ? "debug" : isLevel(options.logLevel) ? options.logLevel : "info";
  syntheticDefault = options.synthetic === true;
}

export function registerTelemetry(next: Listener): void {
  listener = next;
  active = true;
}

export function resetTelemetry(): void {
  listener = () => undefined;
  active = false;
  current = null;
  serviceName = "moah";
  minimumLevel = "info";
  debug = false;
  syntheticDefault = false;
}

export function currentCorrelation(): Correlation | null {
  return current ? { ...current } : null;
}

/** Abre um turno. Reusa identificadores propagados pelo processo de voz quando são válidos. */
export function beginTurn(env: NodeJS.ProcessEnv = process.env): Correlation {
  const sessionId = validUuid(env.MOAH_SESSION_ID) ?? current?.sessionId ?? randomUUID();
  const turnId = validUuid(env.MOAH_TURN_ID) ?? randomUUID();
  const traceId = validTrace(env.MOAH_TRACE_ID) ?? traceIdOf();
  const parentSpanId = validSpan(env.MOAH_PARENT_SPAN_ID);
  const spanId = spanIdOf();
  current = { sessionId, turnId, traceId, spanId, parentSpanId };
  return { ...current };
}

/** Publica a sessão para o processo Python sem gravar fala nem segredo. */
export function publishSession(env: NodeJS.ProcessEnv): void {
  if (!active) {
    return;
  }
  const sessionId = current?.sessionId ?? randomUUID();
  if (!current) {
    current = { sessionId, turnId: randomUUID(), traceId: traceIdOf(), spanId: spanIdOf(), parentSpanId: null };
  }
  env.MOAH_SESSION_ID = sessionId;
}

export function emitTelemetry(input: TelemetryInput): void {
  if (!active || !oneOf(TELEMETRY_EVENTS, input.event)) {
    return;
  }
  try {
    const event = sanitizeTelemetry(input);
    if (LEVEL_RANK[event.level] < LEVEL_RANK[minimumLevel]) {
      return;
    }
    listener(event);
  } catch {
    // Telemetria indisponível não altera a conversa.
  }
}

/**
 * Aceita um objeto solto e devolve só atributos da lista permitida.
 * Chave desconhecida, segredo e texto livre não entram no resultado.
 */
export function sanitizeRaw(input: Record<string, unknown>): TelemetryEvent | null {
  const event = typeof input.event === "string" ? input.event : "";
  if (!oneOf(TELEMETRY_EVENTS, event)) {
    return null;
  }
  const component = oneOf(COMPONENTS, typeof input.component === "string" ? input.component : "cli");
  if (!component) {
    return null;
  }
  return sanitizeTelemetry({
    component,
    event,
    ...(typeof input.level === "string" && isLevel(input.level) ? { level: input.level } : {}),
    ...(typeof input.provider === "string" ? { provider: input.provider } : {}),
    ...(typeof input.model === "string" ? { model: input.model } : {}),
    ...(typeof input.decision === "string" ? { decision: input.decision } : {}),
    ...(typeof input.status === "string" ? { status: input.status } : {}),
    ...(typeof input.category === "string" ? { category: input.category } : {}),
    ...(typeof input.domain === "string" ? { domain: input.domain } : {}),
    ...(typeof input.tool === "string" ? { tool: input.tool } : {}),
    ...(typeof input.sessionId === "string" ? { sessionId: input.sessionId } : {}),
    ...(typeof input.traceId === "string" ? { traceId: input.traceId } : {}),
    ...(typeof input.codigoTransporte === "number" ? { codigoTransporte: input.codigoTransporte } : {}),
    ...(typeof input.durationMs === "number" ? { durationMs: input.durationMs } : {}),
  });
}

export function sanitizeTelemetry(input: TelemetryInput): TelemetryEvent {
  const correlation = ensureCorrelation();
  const category = splitCategory(input.category ?? null);
  const spanId = validSpan(input.spanId) ?? spanIdOf();
  const ownsTurn = spanId === correlation.spanId;
  const parentSpanId = validSpan(input.parentSpanId) ?? (ownsTurn ? correlation.parentSpanId : correlation.spanId);
  return {
    timestamp: new Date().toISOString(),
    level: input.level ?? (input.status === "error" ? "error" : "info"),
    service: serviceName,
    component: oneOf(COMPONENTS, input.component) ?? "cli",
    event: oneOf(TELEMETRY_EVENTS, input.event) ?? "voice.shutdown",
    sessionId: validUuid(input.sessionId) ?? correlation.sessionId,
    turnId: validUuid(input.turnId) ?? correlation.turnId,
    traceId: validTrace(input.traceId) ?? correlation.traceId,
    spanId,
    parentSpanId,
    executionId: boundedId(input.executionId ?? null),
    durationMs: finite(input.durationMs ?? null, 0, 600_000),
    provider: oneOf(PROVIDERS, input.provider ?? null),
    model: input.model && MODEL_TOKEN.test(input.model) ? input.model : input.model ? "outro" : null,
    intent: oneOf(DECISIONS, input.intent ?? null) ?? oneOf(TOOLS, input.intent ?? null),
    domain: oneOf(DOMAINS, input.domain ?? null),
    decision: oneOf(DECISIONS, input.decision ?? null),
    status: oneOf(STATUSES, input.status ?? null),
    category: category.category,
    codigoTransporte: category.codigoTransporte ?? httpCode(input.codigoTransporte ?? null),
    tool: oneOf(TOOLS, input.tool ?? null),
    agent: oneOf(AGENTS, input.agent ?? null),
    stage: oneOf(STAGES, input.stage ?? null),
    result: oneOf(RESULTS, input.result ?? null),
    origin: oneOf(ORIGINS, input.origin ?? null),
    fallback: input.fallback === true,
    clarification: input.clarification === true,
    confirmation: input.confirmation === true,
    synthetic: input.synthetic === true || syntheticDefault,
    attempt: finite(input.attempt ?? null, 0, 20),
    inputTokens: finite(input.inputTokens ?? null, 0, 1_000_000),
    outputTokens: finite(input.outputTokens ?? null, 0, 1_000_000),
    tokensPerSecond: finite(input.tokensPerSecond ?? null, 0, 100_000),
    context: oneOf(CONTEXTS, input.context ?? null),
  };
}

export function splitCategory(raw: string | null): { category: string | null; codigoTransporte: number | null } {
  if (!raw) {
    return { category: null, codigoTransporte: null };
  }
  const match = /^([a-z_]+?)(?:_(\d{3}))?$/.exec(raw);
  if (!match?.[1]) {
    return { category: "outro", codigoTransporte: null };
  }
  const category = oneOf(TELEMETRY_CATEGORIES, match[1]) ?? "outro";
  const code = match[2] ? Number(match[2]) : null;
  return { category, codigoTransporte: code !== null && code >= 100 && code <= 599 ? code : null };
}

export function recordDialogue(input: {
  origin: string;
  decision: string;
  etapa: string;
  category: string | null;
  provider: string | null;
  model: string | null;
  durationMs: number;
  agenda: string;
  domain: string;
}): void {
  const failure = input.category !== null && input.category !== "clima_indisponivel";
  const fallback = input.provider !== null && input.origin === "deterministico" && failure;
  emitTelemetry({
    component: "dialogue",
    event: "dialogue.interpreted",
    origin: input.origin,
    decision: input.decision,
    stage: stageFromEtapa(input.etapa),
    category: input.category,
    provider: input.provider,
    model: input.model,
    durationMs: input.durationMs,
    domain: input.domain,
    intent: input.decision,
    status: input.category ? "error" : "success",
    fallback,
    clarification: input.decision === "esclarecer",
    confirmation: input.decision === "autorizar",
    context: input.decision === "contexto" ? (input.category ? "erro" : "selecionado") : "nenhum",
    tool: input.agenda === "sim" ? "consultar_agenda" : input.decision === "clima" ? "clima" : null,
    ...(current ? { spanId: current.spanId, parentSpanId: current.parentSpanId } : {}),
  });
  if (fallback) {
    emitTelemetry({
      component: "llm",
      event: "llm.fallback",
      provider: input.provider,
      model: input.model,
      category: input.category,
      status: "success",
      origin: "deterministico",
      domain: input.domain,
    });
  }
  if (input.agenda === "sim") {
    emitTelemetry({
      component: "tool",
      event: "tool.execute",
      tool: "consultar_agenda",
      agent: "agenda",
      domain: input.domain,
      status: input.category ? "error" : "success",
      category: input.category,
      durationMs: input.durationMs,
      stage: "execute",
    });
  }
}

export function recordLlm(input: {
  provider: string;
  model: string;
  durationMs: number;
  status: "success" | "error";
  category?: string | null;
  codigoTransporte?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  tokensPerSecond?: number | null;
}): void {
  emitTelemetry({
    component: "llm",
    event: "llm.inference",
    provider: input.provider,
    model: input.model,
    durationMs: input.durationMs,
    status: input.status,
    category: input.category ?? null,
    codigoTransporte: input.codigoTransporte ?? null,
    inputTokens: input.inputTokens ?? null,
    outputTokens: input.outputTokens ?? null,
    tokensPerSecond: input.tokensPerSecond ?? null,
    stage: "interpret",
    level: input.status === "error" ? "error" : "info",
  });
}

export function recordAgent(input: {
  status: string;
  durationMs: number;
  executionId: string | null;
  attempts: number;
  sent: boolean;
}): void {
  const mapped = mapAgentStatus(input.status);
  emitTelemetry({
    component: "agent",
    event: input.status === "duplicate" ? "agent.duplicate" : "agent.execute",
    agent: "cursor",
    tool: "review_us",
    domain: "imex",
    status: mapped.status,
    category: mapped.category,
    durationMs: input.durationMs,
    executionId: input.executionId,
    attempt: input.attempts,
    result: input.sent ? "success" : "ignored",
    stage: "execute",
    level: mapped.status === "error" || mapped.status === "blocked" || mapped.status === "unavailable" ? "warn" : "info",
  });
}

export function recordVoice(input: {
  event: string;
  stage?: string | null;
  status?: string | null;
  result?: string | null;
  durationMs?: number | null;
  category?: string | null;
  domain?: string | null;
  provider?: string | null;
  model?: string | null;
}): void {
  emitTelemetry({
    component: "voice",
    event: input.event,
    stage: input.stage ?? null,
    status: input.status ?? "success",
    result: input.result ?? null,
    durationMs: input.durationMs ?? null,
    category: input.category ?? null,
    domain: input.domain ?? null,
    provider: input.provider ?? null,
    model: input.model ?? null,
  });
}

export function recordProbe(): void {
  beginTurn();
  emitTelemetry({
    component: "llm",
    event: "llm.inference",
    provider: "simulator",
    model: "probe",
    status: "success",
    durationMs: 1,
    synthetic: true,
    stage: "interpret",
  });
  emitTelemetry({
    component: "voice",
    event: "voice.turn",
    status: "success",
    durationMs: 1,
    synthetic: true,
    stage: "total",
    result: "success",
  });
}

function mapAgentStatus(status: string): { status: string; category: string | null } {
  if (status === "concluido") return { status: "success", category: null };
  if (status === "cancelado") return { status: "cancelled", category: "cancelado" };
  if (status === "autenticacao") return { status: "blocked", category: "autenticacao" };
  if (status === "indisponivel") return { status: "unavailable", category: "indisponivel" };
  if (status === "timeout") return { status: "error", category: "timeout" };
  if (status === "resposta_invalida") return { status: "error", category: "resposta_invalida" };
  if (status === "duplicate") return { status: "duplicate", category: null };
  if (status === "falha") return { status: "error", category: "falha" };
  if (status === "desconhecido") return { status: "error", category: "desconhecido" };
  return { status: "error", category: "outro" };
}

function stageFromEtapa(etapa: string): string {
  if (etapa === "inferencia" || etapa === "contrato" || etapa === "deterministico") return "interpret";
  if (etapa === "ferramenta") return "execute";
  if (etapa === "entrada") return "normalize";
  if (etapa === "provedor") return "readiness";
  return "interpret";
}

function ensureCorrelation(): Correlation {
  if (!current) {
    current = {
      sessionId: validUuid(process.env.MOAH_SESSION_ID) ?? randomUUID(),
      turnId: validUuid(process.env.MOAH_TURN_ID) ?? randomUUID(),
      traceId: validTrace(process.env.MOAH_TRACE_ID) ?? traceIdOf(),
      spanId: spanIdOf(),
      parentSpanId: validSpan(process.env.MOAH_PARENT_SPAN_ID),
    };
  }
  return current;
}

function oneOf<T extends string>(allowed: readonly T[], value: string | null | undefined): T | null {
  if (!value) return null;
  return (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

function finite(value: number | null, min: number, max: number): number | null {
  if (value === null || !Number.isFinite(value) || value < min || value > max) return null;
  return value;
}

function httpCode(value: number | null): number | null {
  if (value === null || !Number.isInteger(value) || value < 100 || value > 599) return null;
  return value;
}

function boundedId(value: string | null): string | null {
  if (!value || value.length > 80 || !/^rev_[0-9a-f-]{36}$/i.test(value)) return null;
  return value;
}

function validUuid(value: string | null | undefined): string | null {
  return value && UUID.test(value) ? value.toLowerCase() : null;
}

function validTrace(value: string | null | undefined): string | null {
  return value && TRACE_ID.test(value) ? value : null;
}

function validSpan(value: string | null | undefined): string | null {
  return value && SPAN_ID.test(value) ? value : null;
}

function isLevel(value: string | undefined): value is TelemetryLevel {
  return value === "debug" || value === "info" || value === "warn" || value === "error";
}

export function traceIdOf(): string {
  return randomBytes(16).toString("hex");
}

export function spanIdOf(): string {
  return randomBytes(8).toString("hex");
}
