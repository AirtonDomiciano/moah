import os from "node:os";
import path from "node:path";
import type { YogurtConfig } from "../config.js";

/** Socket Unix do Yogurt no Linux: perfil do aplicativo, não o config do MOAH. */
export function defaultYogurtSocket(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_CONFIG_HOME?.trim() || path.join(os.homedir(), ".config");
  return path.join(base, "Yogurt", "mcp.sock");
}

export function resolveYogurtSocket(config: YogurtConfig, env: NodeJS.ProcessEnv = process.env): string {
  return config.socket ?? defaultYogurtSocket(env);
}
