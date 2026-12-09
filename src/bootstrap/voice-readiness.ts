/** Composes config, the real client and the actual dialogue parser before microphone use. */
import fs from "node:fs";
import path from "node:path";
import { checkDialogueProvider } from "../application/voice/voice-dialogue.js";
import { loadConfig } from "../infrastructure/config.js";
import { resolveLlmSettings } from "../infrastructure/llm/settings.js";
import { installedLocalModels, LOCAL_LLM_MODEL, LOCAL_LLM_URL, saveLocalLlmConfig } from "../infrastructure/llm/local-runtime.js";
import { resolveVoiceModel } from "./voice-model.js";

export interface VoiceReadiness {
  pronto: boolean;
  categoria: string | null;
  orientacao: string;
  provedor: string | null;
  modelo: string | null;
  configuracaoSalva: boolean;
  modelos?: string[];
}

function failed(categoria: string, orientacao: string, modelos?: string[]): VoiceReadiness {
  return { pronto: false, categoria, orientacao, provedor: null, modelo: null, configuracaoSalva: false, ...(modelos ? { modelos } : {}) };
}

export function readinessGuidance(category: string): string {
  if (category === "modelo_indisponivel") return "Não há modelo real configurado. Execute bash scripts/llm/preparar-local.sh para instalar e preparar o motor local documentado.";
  if (category === "configuracao_invalida") return "Revise llm.provider, llm.baseUrl e llm.model no config.json ou as variáveis MOAH_LLM_*. A configuração atual não foi alterada.";
  if (category === "conexao") return "O servidor configurado não respondeu. Confira o serviço moah-llm e execute novamente voz diagnostico.";
  if (category === "timeout") return "A consulta excedeu o prazo configurado. Confira carga inicial, GPU e tempo limite; o modelo não foi substituído por simulador.";
  if (category.startsWith("autenticacao")) return "O servidor rejeitou a autenticação. Confira a credencial localmente, sem publicá-la.";
  if (category === "http_404") return "O servidor respondeu 404. Confira o modelo instalado e a URL base; no Ollama local ela termina em /v1.";
  if (category === "contrato_invalido" || category === "resposta_invalida") return "O servidor respondeu, mas a resposta não atende ao contrato de diálogo JSON. Confira o modelo e sua compatibilidade; não é falha do microfone.";
  return "A chamada de teste falhou. Confira a categoria técnica, o serviço e a configuração e repita voz diagnostico.";
}

export async function voiceReadiness(input: { configDir: string; env: NodeJS.ProcessEnv; preparar?: boolean; modelo?: string; fetchImpl?: typeof fetch }): Promise<VoiceReadiness> {
  let config;
  try { config = loadConfig(input.configDir); } catch { return failed("configuracao_invalida", readinessGuidance("configuracao_invalida")); }
  const file = path.join(input.configDir, "config.json");
  const original = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  let resolution = resolveVoiceModel(config.llm, input.env, input.fetchImpl);
  let settingsToSave = null;
  if (input.preparar && resolution.provider && input.modelo && config.llm.baseUrl !== LOCAL_LLM_URL) {
    return failed("provedor_existente", "Já existe um provedor configurado em outro endereço. A preparação local não o substituiu; revise essa escolha explicitamente.");
  }
  if (input.preparar && (!resolution.provider || input.modelo)) {
    if (Object.keys(input.env).some(key => key.startsWith("MOAH_LLM_") && Boolean(input.env[key]?.trim()))) {
      return failed("sobreposicao_ambiente", "Há variáveis MOAH_LLM_* sobrepondo o arquivo. Use voz diagnostico e ajuste essas variáveis antes de preparar a configuração local.");
    }
    if (resolution.falha?.categoria === "configuracao_invalida") return failed("configuracao_invalida", readinessGuidance("configuracao_invalida"));
    let models;
    try { models = await installedLocalModels(input.fetchImpl); } catch { return failed("runtime_ausente", "Ollama local não está acessível em 127.0.0.1:11434. Execute bash scripts/llm/preparar-local.sh; nenhum modelo foi baixado por este comando."); }
    const selected = input.modelo ?? LOCAL_LLM_MODEL;
    if (!models.includes(selected)) return failed("modelo_nao_instalado", `O modelo selecionado não está instalado. Instale o candidato documentado pelo script ou escolha um dos modelos locais com voz preparar --modelo <nome>.`, models);
    settingsToSave = { provider: "openai-compatible" as const, baseUrl: LOCAL_LLM_URL, model: selected, modelsDir: "/media/projetos/models/ollama", timeoutMs: 120_000 };
    resolution = resolveVoiceModel(settingsToSave, {}, input.fetchImpl);
  }
  if (!resolution.provider) {
    const category = resolution.falha?.categoria ?? "modelo_indisponivel";
    return failed(category, readinessGuidance(category));
  }
  // Configured remote addresses are not probed with synthetic private history: this is a fresh public test.
  const probe = await checkDialogueProvider(resolution.provider);
  if (!probe.pronto) return { ...failed(probe.categoria ?? "falha_inferencia", readinessGuidance(probe.categoria ?? "falha_inferencia")), provedor: resolution.provider.id, modelo: resolution.provider.model };
  if (settingsToSave) {
    try { saveLocalLlmConfig(input.configDir, original, settingsToSave); }
    catch { return failed("gravacao_configuracao", "Não consegui salvar a configuração validada. Confira permissões ou alteração concorrente; o arquivo anterior foi preservado."); }
  }
  // Resolve again using the same precedence that each voice turn uses.
  const effective = resolveLlmSettings(settingsToSave ?? config.llm, input.env, null);
  return { pronto: true, categoria: null, orientacao: "Modelo respondeu pelo cliente e contrato da voz. Pronto para o teste da conversa; microfone e qualidade do diálogo ainda exigem validação real.", provedor: effective.provider, modelo: effective.model, configuracaoSalva: Boolean(settingsToSave) };
}
