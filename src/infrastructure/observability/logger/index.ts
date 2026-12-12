import type { TelemetryEvent } from "../../../domain/observability.js";

/** Corpo JSON pesquisável. Identificadores ficam no corpo, não em label de índice. */
export function logBody(event: TelemetryEvent): string {
  const body: Record<string, string | number | boolean | null> = {
    timestamp: event.timestamp,
    level: event.level,
    service: event.service,
    component: event.component,
    event: event.event,
    sessionId: event.sessionId,
    turnId: event.turnId,
    traceId: event.traceId,
    spanId: event.spanId,
    parentSpanId: event.parentSpanId,
    status: event.status,
    durationMs: event.durationMs,
  };
  if (event.provider) body.provider = event.provider;
  if (event.model) body.model = event.model;
  if (event.intent) body.intent = event.intent;
  if (event.domain) body.domain = event.domain;
  if (event.decision) body.decision = event.decision;
  if (event.category) body.category = event.category;
  if (event.codigoTransporte !== null) body.codigoTransporte = event.codigoTransporte;
  if (event.tool) body.tool = event.tool;
  if (event.agent) body.agent = event.agent;
  if (event.stage) body.stage = event.stage;
  if (event.result) body.result = event.result;
  if (event.origin) body.origin = event.origin;
  if (event.executionId) body.executionId = event.executionId;
  if (event.fallback) body.fallback = true;
  if (event.clarification) body.clarification = true;
  if (event.confirmation) body.confirmation = true;
  if (event.synthetic) body.synthetic = true;
  if (event.inputTokens !== null) body.inputTokens = event.inputTokens;
  if (event.outputTokens !== null) body.outputTokens = event.outputTokens;
  if (event.tokensPerSecond !== null) body.tokensPerSecond = event.tokensPerSecond;
  if (event.context) body.context = event.context;
  if (event.attempt !== null) body.attempt = event.attempt;
  return JSON.stringify(body);
}

export function logAttributes(event: TelemetryEvent): Record<string, string> {
  return { component: event.component, level: event.level };
}
