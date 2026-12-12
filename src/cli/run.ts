import { AppError, exitCodeFor } from "../domain/errors.js";
import { execute } from "./commands.js";

export async function runCli(argv: string[]): Promise<number> {
  const observability = await openObservability();
  try {
    await execute(argv);
    return 0;
  } catch (error) {
    if (error instanceof AppError) {
      process.stderr.write(`${error.message}\n`);
      return exitCodeFor(error.code);
    }
    const message = error instanceof Error ? error.message : "Falha inesperada.";
    process.stderr.write(`${message}\n`);
    return 3;
  } finally {
    await observability.flush();
  }
}

async function openObservability(): Promise<{ flush(): Promise<void> }> {
  if (process.env.MOAH_OBSERVABILITY_ENABLED !== "true") {
    return { async flush() {} };
  }
  try {
    const mod = await import("../bootstrap/observability.js");
    return mod.startObservability(process.env);
  } catch {
    return { async flush() {} };
  }
}
