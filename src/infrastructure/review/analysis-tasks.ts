/** Private, one-shot queue. A lost worker is never restarted implicitly. */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { AnalysisTask, AnalysisTasks } from "../../domain/dialogue-actions.js";
import { reviewWorkItemId } from "../../domain/review.js";
import { delegateReview, type ReviewExecutor, type ReviewProbe } from "../../application/actions/review-delegation.js";

interface StoredTask extends AnalysisTask { deadline: number }
const validId = (id: string) => /^rev_[a-f0-9-]{36}$/.test(id);
const filename = (directory: string, id: string) => {
  if (!validId(id)) throw new Error("Identificador de análise inválido.");
  return path.join(directory, `${id}.json`);
};

export function analysisTasks(dataDir: string, timeoutMs: number, launch = launchWorker): AnalysisTasks {
  const directory = path.join(dataDir, "imex", "analises");
  return {
    async start(us, objetivo) {
      reviewWorkItemId(us);
      if (!["review", "completude", "criterios", "tecnica"].includes(objetivo)) throw new Error("Objetivo inválido.");
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      const task: StoredTask = { id: `rev_${randomUUID()}`, us, objetivo, estado: "aguardando", enviado: false, deadline: Date.now() + timeoutMs + 60_000 };
      fs.writeFileSync(filename(directory, task.id), JSON.stringify(task), { flag: "wx", mode: 0o600 });
      try {
        const pid = await launch(dataDir, task.id);
        fs.writeFileSync(path.join(directory, `${task.id}.pid`), String(pid), { mode: 0o600 });
      } catch {
        task.estado = "falha";
        atomicWrite(directory, task);
      }
      return task;
    },
    async read(id) {
      if (!validId(id)) return null;
      let task: StoredTask;
      try { task = readTask(directory, id); } catch { return null; }
      if (task.estado === "aguardando") {
        let alive = false;
        try { const pid = Number(fs.readFileSync(path.join(directory, `${id}.pid`), "utf8")); if (Number.isInteger(pid) && pid > 0) { process.kill(pid, 0); alive = true; } } catch { /* No proof of a live worker. */ }
        if (!alive || task.deadline < Date.now()) return { ...task, estado: "interrompido" };
      }
      return task;
    },
  };
}

export async function executeAnalysisTask(dataDir: string, id: string, probe: ReviewProbe, executor: ReviewExecutor): Promise<void> {
  const directory = path.join(dataDir, "imex", "analises");
  const task = readTask(directory, id);
  if (task.estado !== "aguardando" || task.deadline < Date.now()) return;
  // The claim survives a crash. An uncertain execution must not be replayed.
  try { fs.closeSync(fs.openSync(path.join(directory, `${id}.claim`), "wx", 0o600)); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return;
    throw error;
  }
  try {
    const report = await delegateReview({ us: Number(task.us), execucao: id, ...(task.objetivo === "review" ? {} : { objetivo: task.objetivo }), signal: AbortSignal.timeout(Math.max(1, task.deadline - Date.now())), probe, executor });
    atomicWrite(directory, { ...task, estado: report.status === "concluido" ? "concluido" : "falha", enviado: report.enviado, report });
  } catch {
    atomicWrite(directory, { ...task, estado: "interrompido" });
  }
}

function readTask(directory: string, id: string): StoredTask {
  const value = JSON.parse(fs.readFileSync(filename(directory, id), "utf8")) as StoredTask;
  reviewWorkItemId(value.us);
  if (value.id !== id || !["review", "completude", "criterios", "tecnica"].includes(value.objetivo) || !["aguardando", "concluido", "falha", "interrompido"].includes(value.estado) || !Number.isFinite(value.deadline) || typeof value.enviado !== "boolean") throw new Error("Registro de análise inválido.");
  return value;
}

function atomicWrite(directory: string, task: StoredTask): void {
  const file = filename(directory, task.id);
  const temp = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(task), { mode: 0o600 });
  fs.renameSync(temp, file);
}

function launchWorker(dataDir: string, id: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", fileURLToPath(new URL("./analysis-worker.js", import.meta.url)), dataDir, id], { detached: true, stdio: "ignore", env: process.env });
    child.once("error", reject);
    child.once("spawn", () => { child.unref(); resolve(child.pid!); });
  });
}
