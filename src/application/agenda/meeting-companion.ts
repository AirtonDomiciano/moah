/** Laço em segundo plano dos avisos de reunião. Não chama o detector “MOAH”. */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultSink, parseWpctl, sinkByName } from "../../infrastructure/audio/audio-hardware.js";
import type { AgendaNoticeConfig, VoiceConfig } from "../../infrastructure/config.js";
import { claimDueAgendaNotice, settleAgendaNotice, syncImexAgendaNotices } from "./agenda-notices.js";
import { AGENDA_NOTICE_KIND, listJobsByKind } from "../runtime/jobs.js";
import type { GoogleConfig } from "../../infrastructure/config.js";

const HEARTBEAT_MS = 1_000;

export function companionPaths(dataDir: string) {
  const agenda = path.join(dataDir, "agenda");
  return {
    agenda,
    heartbeat: path.join(agenda, "acompanhar.json"),
    turno: path.join(agenda, "turno.json"),
    ceder: path.join(agenda, "ceder.json"),
    escuta: path.join(agenda, "escuta.json"),
    falando: path.join(agenda, "falando.json"),
  };
}

export function companionAlive(dataDir: string, now = Date.now()): boolean {
  const file = companionPaths(dataDir).heartbeat;
  if (!fs.existsSync(file)) {
    return false;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { pid?: number; em?: string };
    const em = Date.parse(parsed.em ?? "");
    if (!Number.isFinite(em) || now - em > 8_000) {
      return false;
    }
    if (!parsed.pid || parsed.pid === process.pid) {
      return parsed.pid === process.pid;
    }
    return pidAlive(parsed.pid);
  } catch {
    return false;
  }
}

export async function runMeetingCompanion(input: {
  dataDir: string;
  timeZone: string;
  google: GoogleConfig;
  avisos: AgendaNoticeConfig;
  voz: VoiceConfig;
  now?: () => Date;
  once?: boolean;
  speak?: (sink: string, phrase: string) => Promise<string | null>;
  notify?: (title: string, body: string) => string | null;
}): Promise<void> {
  const paths = companionPaths(input.dataDir);
  fs.mkdirSync(paths.agenda, { recursive: true, mode: 0o700 });
  if (otherCompanion(input.dataDir)) {
    throw new Error("Já existe um acompanhamento de reuniões em execução.");
  }
  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  do {
    writeJson(paths.heartbeat, { pid: process.pid, em: new Date().toISOString() });
    if (!turnBusy(paths.turno)) {
      await speakOnce(input);
    }
    if (input.once || stopped) {
      break;
    }
    await delay(HEARTBEAT_MS);
  } while (!stopped);
  fs.rmSync(paths.heartbeat, { force: true });
  fs.rmSync(paths.falando, { force: true });
  fs.rmSync(paths.ceder, { force: true });
}

async function speakOnce(input: {
  dataDir: string;
  timeZone: string;
  google: GoogleConfig;
  avisos: AgendaNoticeConfig;
  voz: VoiceConfig;
  now?: () => Date;
  speak?: (sink: string, phrase: string) => Promise<string | null>;
  notify?: (title: string, body: string) => string | null;
}): Promise<void> {
  const now = input.now ?? (() => new Date());
  const paths = companionPaths(input.dataDir);
  const cacheFile = path.join(paths.agenda, `imex-${civilDay(input.timeZone, now())}.json`);
  await syncImexAgendaNotices({
    dataDir: input.dataDir,
    timeZone: input.timeZone,
    now: now(),
    domain: "imex",
    google: input.google,
    avisos: input.avisos,
    force: hasDue(input.dataDir, now()) || shouldForce(cacheFile, now()),
  });
  const again = claimDueAgendaNotice({ dataDir: input.dataDir, now });
  if (!again) {
    return;
  }
  const sink = resolveSink(input.voz.saida);
  writeJson(paths.ceder, { em: new Date().toISOString() });
  await waitMic(paths.escuta);
  writeJson(paths.falando, { em: new Date().toISOString(), pid: process.pid });
  const speak = input.speak ?? speakWithPiper;
  const notify = input.notify ?? notifyDesktop;
  let erro: string | null = null;
  try {
    if (sink.ok) {
      erro = await speak(sink.id, again.phrase);
    } else {
      erro = sink.erro;
    }
  } finally {
    fs.rmSync(paths.falando, { force: true });
    fs.rmSync(paths.ceder, { force: true });
  }
  if (erro) {
    settleAgendaNotice({ dataDir: input.dataDir, now }, again.id, "falha", erro);
    process.stderr.write(`erro=${erro}\n`);
    return;
  }
  const aviso = notify(again.title, notificationBody(again.phrase, again.when, again.link));
  if (aviso) {
    process.stderr.write(`erro=${aviso}\n`);
  }
  settleAgendaNotice({ dataDir: input.dataDir, now }, again.id, "entregue", null);
  process.stdout.write(`resultado=aviso evento=${again.eventId}\n`);
}

function hasDue(dataDir: string, now: Date): boolean {
  return listJobsByKind(dataDir, AGENDA_NOTICE_KIND).some((job) => {
    if (job.state !== "pendente" || String(job.payload.domain ?? "") !== "imex") {
      return false;
    }
    const fireAt = Date.parse(String(job.payload.fireAt ?? ""));
    return Number.isFinite(fireAt) && fireAt <= now.getTime();
  });
}

function notificationBody(phrase: string, when: string, link: string | null): string {
  const hora = when ? `Horário: ${when}.` : "";
  const url = link ? `\n${link}` : "";
  return `${hora}\n${phrase}${url}`.trim();
}

function shouldForce(cacheFile: string, now: Date): boolean {
  if (!fs.existsSync(cacheFile)) {
    return true;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(cacheFile, "utf8")) as { fetchedAt?: string | null; stale?: boolean };
    if (parsed.stale || !parsed.fetchedAt) {
      return true;
    }
    return now.getTime() - Date.parse(parsed.fetchedAt) > 2 * 60_000;
  } catch {
    return true;
  }
}

function otherCompanion(dataDir: string): boolean {
  const file = companionPaths(dataDir).heartbeat;
  if (!fs.existsSync(file)) {
    return false;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { pid?: number; em?: string };
    if (!parsed.pid || parsed.pid === process.pid) {
      return false;
    }
    const em = Date.parse(parsed.em ?? "");
    return Number.isFinite(em) && Date.now() - em <= 8_000 && pidAlive(parsed.pid);
  } catch {
    return false;
  }
}

function turnBusy(file: string): boolean {
  if (!fs.existsSync(file)) {
    return false;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { fase?: string; em?: string };
    if (!parsed.fase || parsed.fase === "espera") {
      return false;
    }
    const em = Date.parse(parsed.em ?? "");
    return Number.isFinite(em) && Date.now() - em < 45_000;
  } catch {
    return false;
  }
}

async function waitMic(escuta: string): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < 3_000) {
    if (!fs.existsSync(escuta)) {
      return;
    }
    const age = Date.now() - fs.statSync(escuta).mtimeMs;
    if (age > 1_500) {
      return;
    }
    await delay(100);
  }
}

function resolveSink(saida: string | null): { ok: true; id: string } | { ok: false; erro: string } {
  const status = spawnSync("wpctl", ["status"], { encoding: "utf8" });
  if (status.status !== 0) {
    return { ok: false, erro: "Não li o áudio do PipeWire. O aviso não foi falado." };
  }
  const nodes = parseWpctl(status.stdout);
  const sink = saida ? sinkByName(nodes, saida) : defaultSink(nodes);
  if (!sink) {
    const nomes = nodes.filter((node) => node.kind === "sink").map((node) => node.name).join(", ");
    const porque = saida ? `voz.saida não encontrou “${saida}”.` : "Não há sink padrão no PipeWire.";
    return { ok: false, erro: `${porque} Saídas vistas: ${nomes || "nenhuma"}.` };
  }
  return { ok: true, id: sink.id };
}

async function speakWithPiper(sink: string, phrase: string): Promise<string | null> {
  const script = path.resolve(fileURLToPath(new URL("../../../../scripts/voz/falar_texto.py", import.meta.url)));
  if (!fs.existsSync(script)) {
    return "O script de fala não está no repositório.";
  }
  return await new Promise((resolve) => {
    const child = spawn("python3", [script, "--destino", sink], { stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", () => resolve("python3 não iniciou a fala."));
    child.on("close", (code) => {
      if (code === 0) {
        resolve(null);
        return;
      }
      resolve(stderr.trim() || "A reprodução do aviso falhou.");
    });
    child.stdin.end(phrase);
  });
}

function notifyDesktop(title: string, body: string): string | null {
  const result = spawnSync("notify-send", ["--app-name", "MOAH", "--urgency", "normal", title, body], { encoding: "utf8" });
  if (result.error) {
    return "notify-send não está instalado. A notificação do Debian não saiu.";
  }
  if (result.status !== 0) {
    return "notify-send não entregou a notificação.";
  }
  return null;
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${JSON.stringify(value)}\n`, { mode: 0o600 });
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function civilDay(timeZone: string, now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return parts;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
