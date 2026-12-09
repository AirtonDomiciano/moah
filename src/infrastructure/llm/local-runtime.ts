/** Local Ollama discovery and atomic config merge; no installs or model downloads here. */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { LlmSettings } from "./settings.js";

export const LOCAL_LLM_URL = "http://127.0.0.1:11434/v1";
export const LOCAL_LLM_MODEL = "qwen3.5:9b";

export async function installedLocalModels(fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const response = await fetchImpl("http://127.0.0.1:11434/api/tags", { signal: AbortSignal.timeout(5000), redirect: "error" });
  if (!response.ok) throw new Error("local discovery failed");
  const raw = await response.text();
  if (raw.length > 200_000) throw new Error("invalid local model list");
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || !Array.isArray((value as { models?: unknown }).models)) throw new Error("invalid local model list");
  return [...new Set(((value as { models: unknown[] }).models).flatMap(item => {
    if (!item || typeof item !== "object") return [];
    const r = item as Record<string, unknown>;
    return typeof r.name === "string" && /^[a-zA-Z0-9_./:-]{1,200}$/.test(r.name) && !r.remote_host && !r.name.endsWith(":cloud") ? [r.name] : [];
  }))];
}

export function saveLocalLlmConfig(configDir: string, original: string | null, settings: Partial<LlmSettings>): void {
  const file = path.join(configDir, "config.json");
  if ((fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null) !== original) throw new Error("configuration changed");
  const record = original === null ? {} : JSON.parse(original) as Record<string, unknown>;
  const previous = record.llm && typeof record.llm === "object" ? record.llm as Record<string, unknown> : {};
  record.llm = { ...previous, ...settings };
  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    // Preserve the exact previous config outside Git for recovery, including unrelated settings.
    if (original !== null) fs.writeFileSync(`${file}.before-llm-${randomUUID()}.bak`, original, { flag: "wx", mode: 0o600 });
    if ((fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null) !== original) throw new Error("configuration changed");
    fs.renameSync(temporary, file);
  } finally { fs.rmSync(temporary, { force: true }); }
}
