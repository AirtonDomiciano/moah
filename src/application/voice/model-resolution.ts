import type { LlmProvider } from "../../domain/llm.js";

export type VoiceModelFailure = {
  etapa: "configuracao" | "provedor";
  categoria: "configuracao_invalida" | "modelo_indisponivel";
};

export interface VoiceModelResolution {
  provider: LlmProvider | null;
  falha: VoiceModelFailure | null;
}

