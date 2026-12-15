import { startObservability } from "../../dist/src/bootstrap/observability.js";
import { recordProbe } from "../../dist/src/domain/observability.js";

process.env.MOAH_OBSERVABILITY_ENABLED = "true";
process.env.MOAH_OTEL_ENDPOINT = process.env.MOAH_OTEL_ENDPOINT ?? "http://127.0.0.1:4318";
process.env.MOAH_OTEL_SERVICE_NAME = "moah";
process.env.MOAH_LOG_LEVEL = "info";

const handle = startObservability(process.env);
recordProbe();
await handle.flush();
console.log("Sonda sintética enviada. Os eventos usam synthetic=true e model=probe.");
