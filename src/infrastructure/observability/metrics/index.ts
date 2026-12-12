import type { TelemetryEvent } from "../../../domain/observability.js";

export interface MetricPoint {
  name: string;
  kind: "counter" | "histogram";
  value: number;
  labels: Record<string, string>;
}

const LABEL_KEYS = [
  "provider", "model", "status", "category", "synthetic", "domain", "decision",
  "tool", "agent", "stage", "result", "direction",
] as const;

/** Converte um evento em métricas de baixa cardinalidade. Identificadores de turno não viram label. */
export function metricPoints(event: TelemetryEvent): MetricPoint[] {
  const synthetic = event.synthetic ? "true" : "false";
  const points: MetricPoint[] = [];
  const seconds = event.durationMs === null ? null : event.durationMs / 1000;

  if (event.event === "voice.session") {
    points.push(counter("moah_voice_sessions", { domain: event.domain ?? "none", synthetic }));
  }
  if (event.event === "voice.turn") {
    points.push(counter("moah_voice_turns", { status: event.status ?? "success", synthetic }));
    if (seconds !== null) points.push(histogram("moah_voice_pipeline_duration_seconds", seconds, { synthetic }));
  }
  if (event.event === "voice.wake") {
    points.push(counter("moah_voice_wake_word", { result: event.result ?? "rejected", synthetic }));
  }
  if (event.event === "audio.capture" && seconds !== null) {
    points.push(histogram("moah_voice_stage_duration_seconds", seconds, { stage: "capture", synthetic }));
  }
  if (event.event === "voice.dispatch" && seconds !== null) {
    points.push(histogram("moah_voice_stage_duration_seconds", seconds, { stage: "execute", synthetic }));
  }
  if (event.event === "speech.transcribe" && seconds !== null) {
    points.push(histogram("moah_voice_transcription_duration_seconds", seconds, { synthetic }));
    points.push(histogram("moah_voice_stage_duration_seconds", seconds, { stage: "transcribe", synthetic }));
  }
  if (event.event === "speech.synthesize" && seconds !== null) {
    points.push(histogram("moah_voice_synthesis_duration_seconds", seconds, { synthetic }));
    points.push(histogram("moah_voice_stage_duration_seconds", seconds, { stage: event.stage === "greeting" ? "greeting" : "synthesize", synthetic }));
  }
  if (event.event === "dialogue.interpreted") {
    points.push(counter("moah_dialogue_decisions", {
      decision: event.decision ?? "outro",
      domain: event.domain ?? "none",
      status: event.status ?? "success",
      synthetic,
    }));
    if (event.clarification) points.push(counter("moah_dialogue_clarifications", { domain: event.domain ?? "none", synthetic }));
    if (event.confirmation) points.push(counter("moah_dialogue_confirmations", { domain: event.domain ?? "none", synthetic }));
    if (event.decision === "contexto" && event.category) {
      points.push(counter("moah_dialogue_context_errors", { domain: event.domain ?? "none", synthetic }));
    }
    if (seconds !== null) {
      points.push(histogram("moah_voice_stage_duration_seconds", seconds, { stage: "interpret", synthetic }));
    }
    if (!event.parentSpanId) {
      points.push(counter("moah_voice_turns", { status: event.status ?? "success", synthetic }));
    }
    if (event.category === "contrato_invalido") {
      points.push(counter("moah_llm_contract_errors", {
        provider: event.provider ?? "none",
        model: event.model ?? "none",
        synthetic,
      }));
    }
  }
  if (event.event === "llm.inference") {
    points.push(counter("moah_llm_requests", {
      provider: event.provider ?? "none",
      model: event.model ?? "none",
      status: event.status ?? "success",
      synthetic,
    }));
    if (seconds !== null) {
      points.push(histogram("moah_llm_request_duration_seconds", seconds, {
        provider: event.provider ?? "none",
        model: event.model ?? "none",
        synthetic,
      }));
    }
    if (event.status === "error") {
      points.push(counter("moah_llm_errors", {
        provider: event.provider ?? "none",
        model: event.model ?? "none",
        category: event.category ?? "outro",
        synthetic,
      }));
    }
    if (event.inputTokens !== null) {
      points.push(counter("moah_llm_tokens", { provider: event.provider ?? "none", model: event.model ?? "none", direction: "input", synthetic }, event.inputTokens));
    }
    if (event.outputTokens !== null) {
      points.push(counter("moah_llm_tokens", { provider: event.provider ?? "none", model: event.model ?? "none", direction: "output", synthetic }, event.outputTokens));
    }
    if (event.tokensPerSecond !== null) {
      points.push(histogram("moah_llm_tokens_per_second", event.tokensPerSecond, {
        provider: event.provider ?? "none",
        model: event.model ?? "none",
        synthetic,
      }));
    }
  }
  if (event.event === "llm.fallback") {
    points.push(counter("moah_llm_fallback", {
      provider: event.provider ?? "none",
      model: event.model ?? "none",
      category: event.category ?? "outro",
      synthetic,
    }));
  }
  if (event.event === "tool.execute") {
    points.push(counter("moah_tool_executions", {
      tool: event.tool ?? "outro",
      status: event.status ?? "success",
      domain: event.domain ?? "none",
      synthetic,
    }));
    if (seconds !== null) {
      points.push(histogram("moah_tool_execution_duration_seconds", seconds, { tool: event.tool ?? "outro", synthetic }));
      points.push(histogram("moah_voice_stage_duration_seconds", seconds, { stage: "execute", synthetic }));
    }
    if (event.status === "error" || event.status === "blocked" || event.status === "unavailable") {
      points.push(counter("moah_tool_errors", {
        tool: event.tool ?? "outro",
        category: event.category ?? "outro",
        synthetic,
      }));
    }
  }
  if (event.event === "agent.execute" || event.event === "agent.duplicate") {
    points.push(counter("moah_agent_executions", {
      agent: event.agent ?? "cursor",
      status: event.status ?? "success",
      synthetic,
    }));
    if (seconds !== null && event.event === "agent.execute") {
      points.push(histogram("moah_agent_execution_duration_seconds", seconds, { agent: event.agent ?? "cursor", synthetic }));
    }
    if (event.status === "error" || event.status === "blocked" || event.status === "unavailable") {
      points.push(counter("moah_agent_errors", {
        agent: event.agent ?? "cursor",
        category: event.category ?? "outro",
        synthetic,
      }));
    }
  }
  if (event.event === "speech.playback" && seconds !== null) {
    points.push(histogram("moah_voice_response_duration_seconds", seconds, { synthetic }));
  }
  return points.map(restrictLabels);
}

export function labelKeys(point: MetricPoint): string[] {
  return Object.keys(point.labels);
}

function counter(name: string, labels: Record<string, string>, value = 1): MetricPoint {
  return { name, kind: "counter", value, labels };
}

function histogram(name: string, value: number, labels: Record<string, string>): MetricPoint {
  return { name, kind: "histogram", value, labels };
}

function restrictLabels(point: MetricPoint): MetricPoint {
  const labels: Record<string, string> = {};
  for (const key of LABEL_KEYS) {
    const value = point.labels[key];
    if (value) labels[key] = value;
  }
  return { ...point, labels };
}
