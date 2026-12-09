/** Liga o provedor já configurado. Não escolhe modelo, não baixa pesos e não abre provedor remoto. */

import type { VoiceModelResolution } from "../application/voice/model-resolution.js";
import type { LlmSettings } from "../infrastructure/llm/settings.js";
import { resolveLlmSettings } from "../infrastructure/llm/settings.js";
import { createLlmProvider, readApiKey } from "../infrastructure/llm/create-provider.js";

export function resolveVoiceModel(fileSettings: Partial<LlmSettings>, env: NodeJS.ProcessEnv, fetchImpl?: typeof fetch): VoiceModelResolution {
  try {
    const settings = resolveLlmSettings(fileSettings, env, null);
    if (settings.provider === "simulator") {
      return { provider: null, falha: { etapa: "provedor", categoria: "modelo_indisponivel" } };
    }
    return { provider: createLlmProvider(settings, readApiKey(env), fetchImpl), falha: null };
  } catch {
    return { provider: null, falha: { etapa: "configuracao", categoria: "configuracao_invalida" } };
  }
}
