import { configureTelemetry, registerTelemetry, resetTelemetry } from "../domain/observability.js";
import { readObservabilityConfig } from "../infrastructure/observability/config.js";
import { createTelemetryRuntime, type TelemetryRuntime } from "../infrastructure/observability/runtime.js";

export interface ObservabilityHandle {
  flush(): Promise<void>;
}

/** Liga o exportador só quando a variável pede. Fora isso, a conversa segue sem telemetria. */
export function startObservability(env: NodeJS.ProcessEnv = process.env): ObservabilityHandle {
  const config = readObservabilityConfig(env);
  if (!config.enabled || !config.endpoint) {
    return { async flush() {} };
  }
  let runtime: TelemetryRuntime;
  try {
    runtime = createTelemetryRuntime(config);
  } catch {
    return { async flush() {} };
  }
  configureTelemetry({
    serviceName: config.serviceName,
    logLevel: config.logLevel,
    debug: config.debug,
  });
  registerTelemetry((event) => runtime.push(event));
  return {
    async flush() {
      try {
        await runtime.flush();
      } catch {
        // Coletor ausente não muda o código de saída.
      } finally {
        resetTelemetry();
      }
    },
  };
}
