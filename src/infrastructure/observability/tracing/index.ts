import type { Attributes } from "@opentelemetry/api";
import type { TelemetryEvent } from "../../../domain/observability.js";

/** Atributos de span. Sem fala, prompt, áudio ou credencial. */
export function spanAttributes(event: TelemetryEvent): Attributes {
  const attributes: Attributes = {
    component: event.component,
    event: event.event,
    synthetic: event.synthetic,
  };
  if (event.status) attributes.status = event.status;
  if (event.category) attributes.category = event.category;
  if (event.provider) attributes.provider = event.provider;
  if (event.model) attributes.model = event.model;
  if (event.decision) attributes.decision = event.decision;
  if (event.tool) attributes.tool = event.tool;
  if (event.agent) attributes.agent = event.agent;
  if (event.domain) attributes.domain = event.domain;
  if (event.stage) attributes.stage = event.stage;
  if (event.result) attributes.result = event.result;
  if (event.origin) attributes.origin = event.origin;
  if (event.executionId) attributes.executionId = event.executionId;
  if (event.codigoTransporte !== null) attributes.codigoTransporte = event.codigoTransporte;
  attributes.sessionId = event.sessionId;
  attributes.turnId = event.turnId;
  return attributes;
}

export function spanTimes(event: TelemetryEvent): { start: number; end: number } {
  const end = Date.parse(event.timestamp);
  const safeEnd = Number.isFinite(end) ? end : Date.now();
  const duration = event.durationMs ?? 0;
  return { start: safeEnd - duration, end: safeEnd };
}
