export interface ObservabilityConfig {
  enabled: boolean;
  logLevel: "debug" | "info" | "warn" | "error";
  endpoint: string | null;
  serviceName: string;
  debug: boolean;
  flushMs: number;
}

const SERVICE_NAME = /^[a-z0-9_-]{1,32}$/;

/** Lê a configuração pública. Endpoint com usuário ou senha é recusado. */
export function readObservabilityConfig(env: NodeJS.ProcessEnv): ObservabilityConfig {
  const enabled = env.MOAH_OBSERVABILITY_ENABLED === "true";
  const logLevel = env.MOAH_LOG_LEVEL === "debug" || env.MOAH_LOG_LEVEL === "warn" || env.MOAH_LOG_LEVEL === "error"
    ? env.MOAH_LOG_LEVEL
    : "info";
  const serviceName = env.MOAH_OTEL_SERVICE_NAME && SERVICE_NAME.test(env.MOAH_OTEL_SERVICE_NAME)
    ? env.MOAH_OTEL_SERVICE_NAME
    : "moah";
  const flushRaw = Number(env.MOAH_OTEL_FLUSH_MS ?? "250");
  const flushMs = Number.isFinite(flushRaw) ? Math.min(1000, Math.max(50, Math.trunc(flushRaw))) : 250;
  return {
    enabled: enabled && endpointOf(env.MOAH_OTEL_ENDPOINT) !== null,
    logLevel,
    endpoint: enabled ? endpointOf(env.MOAH_OTEL_ENDPOINT) : null,
    serviceName,
    debug: env.MOAH_OBSERVABILITY_DEBUG === "true",
    flushMs,
  };
}

export function endpointOf(value: string | undefined): string | null {
  const raw = (value ?? "http://127.0.0.1:4318").trim();
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
    return null;
  }
  url.hash = "";
  url.search = "";
  return url.toString().replace(/\/$/, "");
}
