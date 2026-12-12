import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { emptyDialogue, executeDialogueTurn } from "../src/application/voice/voice-dialogue.js";
import { observeLlmProvider } from "../src/infrastructure/llm/observe-provider.js";
import { OpenAiCompatibleProvider } from "../src/infrastructure/llm/openai-compatible.js";
import { endpointOf, readObservabilityConfig } from "../src/infrastructure/observability/config.js";
import { logBody } from "../src/infrastructure/observability/logger/index.js";
import { labelKeys, metricPoints } from "../src/infrastructure/observability/metrics/index.js";
import { createTelemetryRuntime } from "../src/infrastructure/observability/runtime.js";
import { LlmProviderError } from "../src/domain/llm.js";
import {
  beginTurn,
  recordDialogue,
  recordLlm,
  recordProbe,
  registerTelemetry,
  resetTelemetry,
  sanitizeRaw,
  telemetryActive,
  type TelemetryEvent,
} from "../src/domain/observability.js";
import { cliWorkspace } from "./helpers.js";

test("configuração recusa endpoint com senha e fica inativa por padrão", () => {
  assert.equal(readObservabilityConfig({}).enabled, false);
  assert.equal(endpointOf("http://user:segredo@127.0.0.1:4318"), null);
  assert.equal(endpointOf("http://127.0.0.1:4318"), "http://127.0.0.1:4318");
  const ligado = readObservabilityConfig({
    MOAH_OBSERVABILITY_ENABLED: "true",
    MOAH_OTEL_ENDPOINT: "http://127.0.0.1:4318",
    MOAH_LOG_LEVEL: "warn",
    MOAH_OTEL_FLUSH_MS: "10",
  });
  assert.equal(ligado.enabled, true);
  assert.equal(ligado.logLevel, "warn");
  assert.equal(ligado.flushMs, 50);
});

test("sanitização remove segredo, fala e identificador fora do formato", () => {
  resetTelemetry();
  const event = sanitizeRaw({
    component: "llm",
    event: "llm.inference",
    model: "qwen3.5:9b",
    provider: "openai-compatible",
    status: "error",
    category: "http_503",
    authorization: "Bearer segredo-super",
    prompt: "texto privado da conversa",
    texto: "Que horas são?",
    sessionId: "nao-e-uuid",
  });
  assert.ok(event);
  const serial = JSON.stringify(event);
  assert.equal(serial.includes("segredo"), false);
  assert.equal(serial.includes("privado"), false);
  assert.equal(serial.includes("Que horas"), false);
  assert.equal(serial.includes("authorization"), false);
  assert.equal(event.model, "qwen3.5:9b");
  assert.equal(event.category, "http");
  assert.equal(event.codigoTransporte, 503);
  assert.equal(sanitizeRaw({ component: "llm", event: "prompt", prompt: "segredo" }), null);
});

test("métricas não usam sessão nem trace como label", () => {
  resetTelemetry();
  registerTelemetry(() => undefined);
  beginTurn({
    MOAH_SESSION_ID: "11111111-1111-4111-8111-111111111111",
    MOAH_TURN_ID: "22222222-2222-4222-8222-222222222222",
    MOAH_TRACE_ID: "0123456789abcdef0123456789abcdef",
    MOAH_PARENT_SPAN_ID: "0123456789abcdef",
  });
  const captured: TelemetryEvent[] = [];
  registerTelemetry((event) => captured.push(event));
  recordLlm({ provider: "openai-compatible", model: "qwen3.5:9b", durationMs: 860, status: "success", inputTokens: 12, outputTokens: 4 });
  recordDialogue({
    origin: "modelo",
    decision: "esclarecer",
    etapa: "inferencia",
    category: null,
    provider: "openai-compatible",
    model: "qwen3.5:9b",
    durationMs: 860,
    agenda: "nao",
    domain: "pessoal",
  });
  const llm = captured.find((event) => event.event === "llm.inference");
  const dialogue = captured.find((event) => event.event === "dialogue.interpreted");
  assert.ok(llm && dialogue);
  assert.equal(llm.sessionId, "11111111-1111-4111-8111-111111111111");
  assert.equal(llm.traceId, "0123456789abcdef0123456789abcdef");
  assert.equal(dialogue.parentSpanId, "0123456789abcdef");
  assert.equal(llm.parentSpanId, dialogue.spanId);
  for (const event of captured) {
    for (const point of metricPoints(event)) {
      for (const key of labelKeys(point)) {
        assert.equal(["sessionId", "turnId", "traceId", "spanId", "executionId"].includes(key), false);
      }
    }
  }
  assert.equal(captured.some((event) => event.clarification), true);
  assert.equal(logBody(llm).includes("qwen3.5:9b"), true);
  resetTelemetry();
});

test("provedor observado relança o mesmo erro e não grava a chave", async () => {
  resetTelemetry();
  const seen: TelemetryEvent[] = [];
  registerTelemetry((event) => seen.push(event));
  const provider = observeLlmProvider(new OpenAiCompatibleProvider({
    baseUrl: "http://127.0.0.1:9/v1",
    model: "qwen3.5:9b",
    timeoutMs: 1000,
    apiKey: "segredo-de-teste",
    fetchImpl: async () => {
      throw new TypeError("fetch failed");
    },
  }));
  await assert.rejects(
    () => provider.complete({ messages: [{ role: "user", content: "Que horas são?" }], tools: [] }),
    (error: unknown) => error instanceof LlmProviderError && error.category === "conexao",
  );
  assert.equal(seen[0]?.category, "conexao");
  assert.equal(JSON.stringify(seen).includes("segredo-de-teste"), false);
  assert.equal(JSON.stringify(seen).includes("Que horas"), false);
  resetTelemetry();
});

test("telemetria desligada não muda o pedido falado", async () => {
  resetTelemetry();
  assert.equal(telemetryActive(), false);
  const workspace = cliWorkspace();
  try {
    const result = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-12T15:00:00.000Z") },
      domain: "pessoal",
      text: "Que horas são?",
      state: emptyDialogue(),
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider: null,
    });
    assert.equal(result.status, "ok");
    assert.match(result.speak ?? "", /\d/);
  } finally {
    workspace.cleanup();
    resetTelemetry();
  }
});

test("ouvinte que falha não impede o diálogo", async () => {
  const workspace = cliWorkspace();
  registerTelemetry(() => {
    throw new Error("coletor indisponível");
  });
  try {
    const result = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-12T15:00:00.000Z") },
      domain: "pessoal",
      text: "Que horas são?",
      state: emptyDialogue(),
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider: null,
    });
    assert.equal(result.status, "ok");
  } finally {
    workspace.cleanup();
    resetTelemetry();
  }
});

test("flush para um coletor ausente termina no limite", async () => {
  const runtime = createTelemetryRuntime({
    enabled: true,
    logLevel: "info",
    endpoint: "http://127.0.0.1:9",
    serviceName: "moah",
    debug: false,
    flushMs: 80,
  });
  registerTelemetry((event) => runtime.push(event));
  recordProbe();
  const started = Date.now();
  await runtime.flush();
  assert.ok(Date.now() - started < 2000);
  resetTelemetry();
});

test("exportação OTLP entrega log, métrica e trace antes de encerrar", async () => {
  const paths: string[] = [];
  const server = http.createServer((request, response) => {
    paths.push(request.url ?? "");
    response.writeHead(200);
    response.end("{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const runtime = createTelemetryRuntime({
    enabled: true,
    logLevel: "info",
    endpoint: `http://127.0.0.1:${address.port}`,
    serviceName: "moah",
    debug: false,
    flushMs: 1000,
  });
  registerTelemetry((event) => runtime.push(event));
  recordProbe();
  try {
    await runtime.flush();
  } finally {
    resetTelemetry();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
  assert.ok(paths.some((path) => path.includes("/v1/logs")));
  assert.ok(paths.some((path) => path.includes("/v1/metrics")));
  assert.ok(paths.some((path) => path.includes("/v1/traces")));
});
