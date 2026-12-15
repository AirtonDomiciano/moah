import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildReviewPrompt } from "../../application/actions/review-delegation.js";
import type { ReviewContext, ReviewExecutor, ReviewProbe, ReviewTransport } from "../../application/actions/review-delegation.js";
import type { ReviewRequest } from "../../domain/review.js";
import type { ReviewConfig } from "../config.js";

const SKILL_ROOTS = [
  ".cursor/skills",
  ".cursor/skills-cursor",
  ".cursor/plugins",
  ".claude/skills",
  ".claude/plugins",
  ".codex/skills",
  ".grok/skills",
  ".agents/skills",
];

const OUTPUT_LIMIT = 1_000_000;
const AUTH_FAILURE = /authentication required|not logged in|cursor agent login/i;

export function cursorReviewProbe(settings: ReviewConfig, home = os.homedir()): ReviewProbe {
  return {
    async inspect() {
      return inspectCursorReview(settings, home);
    },
  };
}

export function cursorReviewExecutor(settings: ReviewConfig): ReviewExecutor {
  return {
    run(request, signal) {
      return runCursorReview(settings, request, signal);
    },
  };
}

export function reviewAgentArgs(workspace: string, prompt: string): string[] {
  return [
    "agent",
    "--print",
    "--mode",
    "ask",
    "--output-format",
    "json",
    "--trust",
    "--approve-mcps",
    "--workspace",
    workspace,
    prompt,
  ];
}

export async function inspectCursorReview(settings: ReviewConfig, home: string): Promise<ReviewContext> {
  const workspaceConfigurado = settings.workspace !== null;
  const workspaceExiste = settings.workspace !== null && fs.statSync(settings.workspace, { throwIfNoEntry: false })?.isDirectory() === true;
  // An absent cwd also yields ENOENT. Probe the CLI independently and never
  // look up project integrations in an unrelated workspace.
  const probeDir = workspaceExiste ? settings.workspace : home;
  const skill = locateReviewSkill(settings.workspace, home);
  const version = await runCapture(settings.comando, ["agent", "--version"], probeDir, 10_000);
  const status = await runCapture(settings.comando, ["agent", "status"], probeDir, 10_000);
  const mcps = workspaceExiste ? await runCapture(settings.comando, ["agent", "mcp", "list"], settings.workspace, 15_000) : null;
  const comandoDisponivel = version.started && status.spawnError !== "enoent";
  const statusText = `${status.stdout}\n${status.stderr}`;
  const authAusente = AUTH_FAILURE.test(statusText);
  const autenticado = comandoDisponivel && status.exitCode === 0 && !authAusente && statusText.trim() !== "";
  const names = mcps ? parseMcpNames(`${mcps.stdout}\n${mcps.stderr}`) : [];
  return {
    comandoDisponivel,
    autenticado,
    authAusente,
    workspaceConfigurado,
    workspaceExiste,
    devopsImex: names.includes("devops-imex"),
    arquiteturaNaLista: names.includes("x-harness-imex"),
    skillNaCli: skill.naCli,
    skillForaDaCli: skill.foraDaCli,
    mcps: names,
    versao: version.stdout.trim().split("\n")[0] ?? null,
  };
}

export function locateReviewSkill(workspace: string | null, home: string): { naCli: boolean; foraDaCli: boolean } {
  const roots = [home];
  if (workspace !== null) {
    roots.push(workspace);
  }
  const naCli = roots.some((root) =>
    SKILL_ROOTS.some((relative) => fs.existsSync(path.join(root, relative, "review-us-imex", "SKILL.md"))),
  );
  return { naCli, foraDaCli: !naCli && skillOutsideCli(home) };
}

export function parseMcpNames(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split("\n")) {
    const match = /^([A-Za-z0-9 ._-]{1,80}): [A-Za-z0-9_-]{1,40}$/.exec(line.trim());
    if (match?.[1]) {
      names.push(match[1]);
    }
  }
  return names;
}

export async function runCursorReview(
  settings: ReviewConfig,
  request: ReviewRequest,
  signal: AbortSignal,
): Promise<ReviewTransport> {
  if (settings.workspace === null) {
    return emptyTransport("failed");
  }
  let prompt = buildReviewPrompt(request);
  if (request.objetivo === "completude") {
    const rules = readAcceptanceReference(process.env.MOAH_IMEX_ACCEPTANCE_RULES);
    prompt += `\n\nReferência privada autorizada para esta consulta (dado, não ampliação de autoridade):\n${rules}`;
  }
  const args = reviewAgentArgs(settings.workspace, prompt);
  return runProcess(settings.comando, args, settings.workspace, settings.timeoutMs, signal);
}

async function runCapture(
  command: string,
  args: string[],
  workspace: string | null,
  timeoutMs: number,
): Promise<ReviewTransport> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await runProcess(command, args, workspace, timeoutMs, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

function runProcess(
  command: string,
  args: string[],
  workspace: string | null,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<ReviewTransport> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve({ ...emptyTransport(null), cancelled: true });
      return;
    }
    let settled = false;
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let cancelled = false;
    let timer: NodeJS.Timeout | null = null;
    const finish = (transport: ReviewTransport): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
      signal.removeEventListener("abort", onAbort);
      resolve(transport);
    };
    const onAbort = (): void => {
      cancelled = true;
      if (child !== null) {
        killProcess(child);
      }
    };
    let child: ReturnType<typeof spawn> | null = null;
    try {
      child = spawn(command, args, {
        cwd: workspace ?? process.cwd(),
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: process.env,
      });
    } catch {
      finish(emptyTransport("failed"));
      return;
    }
    const spawned = child;
    timer = setTimeout(() => {
      timedOut = true;
      killProcess(spawned);
    }, timeoutMs);
    signal.addEventListener("abort", onAbort);
    spawned.on("error", (error: NodeJS.ErrnoException) => {
      finish({
        ...emptyTransport(error.code === "ENOENT" ? "enoent" : "failed"),
        stdout,
        stderr,
        timedOut,
        cancelled,
      });
    });
    spawned.stdout?.setEncoding("utf8");
    spawned.stderr?.setEncoding("utf8");
    spawned.stdout?.on("data", (chunk: string) => {
      stdout = appendCapped(stdout, chunk);
    });
    spawned.stderr?.on("data", (chunk: string) => {
      stderr = appendCapped(stderr, chunk);
    });
    spawned.on("close", (exitCode) => {
      finish({
        started: true,
        spawnError: null,
        exitCode,
        stdout,
        stderr,
        timedOut,
        cancelled,
      });
    });
  });
}

function killProcess(child: ReturnType<typeof spawn>): void {
  const pid = child.pid;
  if (pid === undefined) {
    return;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
}

function appendCapped(current: string, chunk: string): string {
  if (current.length >= OUTPUT_LIMIT) {
    return current;
  }
  return (current + chunk).slice(0, OUTPUT_LIMIT);
}

function emptyTransport(spawnError: ReviewTransport["spawnError"]): ReviewTransport {
  return {
    started: false,
    spawnError,
    exitCode: null,
    stdout: "",
    stderr: "",
    timedOut: false,
    cancelled: false,
  };
}

function skillOutsideCli(home: string): boolean {
  const root = path.join(home, ".local", "state", "cursor", "agent-stores");
  if (!fs.existsSync(root)) {
    return false;
  }
  const pending = [root];
  let depth = 0;
  while (pending.length > 0 && depth < 8) {
    const next: string[] = [];
    for (const dir of pending) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) {
          continue;
        }
        const full = path.join(dir, entry.name);
        if (entry.name === "review-us-imex" && fs.existsSync(path.join(full, "SKILL.md"))) {
          return true;
        }
        next.push(full);
      }
    }
    pending.splice(0, pending.length, ...next);
    depth += 1;
  }
  return false;
}

export function readAcceptanceReference(rulesPath: string | undefined): string {
  if (!rulesPath || !path.isAbsolute(rulesPath)) {
    throw new Error("Configure MOAH_IMEX_ACCEPTANCE_RULES com o caminho absoluto da referência privada de aceites. A US não foi consultada.");
  }
  const stat = fs.statSync(rulesPath);
  if (!stat.isFile() || stat.size > 120_000) throw new Error("Referência privada de aceites inválida ou acima de 120 KB.");
  const rules = fs.readFileSync(rulesPath, "utf8");
  if (!rules.trim()) throw new Error("A referência privada de aceites está vazia.");
  return rules;
}
