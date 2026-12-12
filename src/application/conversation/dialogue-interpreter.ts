/** The only model interpretation entry point for voice and transcribed text. */
import type { Domain } from "../../domain/constants.js";
import type { LlmProvider } from "../../domain/llm.js";
import { normalizeUtterance, stripWake } from "../../domain/speech-text.js";
import type { VoiceDialogue } from "../voice/voice-dialogue.js";
import type { ContextCatalog } from "./context-catalog.js";
import { conversationPrompt, interpretationPayload, asksCurrentPublicFact } from "./dialogue-context.js";
import { weatherIsFresh } from "../agenda/weather-dialogue.js";

export class DialogueContractError extends Error {
  constructor(readonly reason = "schema") {
    super("contrato");
  }
}

export type DialogueStage =
  | { tipo: "responder"; texto: string }
  | { tipo: "esclarecer"; texto: string; hipotese: string | null }
  | { tipo: "encerrar"; texto: string }
  | { tipo: "recuperar"; contextos: string[]; consulta: string }
  | { tipo: "ferramenta"; acao: string; valor: string; contexto?: string | null; parametros?: Record<string, unknown> }
  | { tipo: "capacidades"; acao: string }
  | { tipo: "delegar"; objetivo: "review" | "completude" | "criterios" | "tecnica"; us: string[]; modo: "solicitar" | "propor" | "corrigir" | "repetir" }
  | { tipo: "confirmar"; propostaId: string }
  | { tipo: "recusar" }
  | { tipo: "tarefas" };

export type ConversationInterpretation = { etapas: DialogueStage[]; modelo: string | null };

const string = { type: "string" };
function object(properties: Record<string, unknown>) {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}
const stage = (tipo: string, fields: Record<string, unknown> = {}) => object({ tipo: { const: tipo }, ...fields });
export const DIALOGUE_SCHEMA = {
  name: "moah_dialogue",
  schema: object({ etapas: { type: "array", minItems: 1, maxItems: 4, items: { anyOf: [
    stage("responder", { texto: string }), stage("encerrar", { texto: string }),
    stage("esclarecer", { texto: string, hipotese: { type: ["string", "null"] } }),
    stage("recuperar", { contextos: { type: "array", maxItems: 3, items: string }, consulta: string }),
    stage("ferramenta", { acao: { enum: ["clock", "agenda", "pending", "checkpoint", "summary", "day", "yogurt", "reminder", "weather", "web"] }, valor: string, contexto: { type: ["string", "null"] } }),
    stage("capacidades", { acao: string }),
    stage("delegar", { objetivo: { enum: ["review", "completude", "criterios", "tecnica"] }, us: { type: "array", maxItems: 10, items: { type: "string", pattern: "^[1-9][0-9]{0,8}$" } }, modo: { enum: ["solicitar", "propor", "corrigir", "repetir"] } }),
    stage("confirmar", { propostaId: string }), stage("recusar"), stage("tarefas"),
  ] } } }),
};

/** Uma inferência limitada. O modelo não recebe ferramentas e não executa nada. */
export async function interpretConversation(
  provider: LlmProvider,
  domain: Domain,
  state: VoiceDialogue,
  text: string,
  catalog: ContextCatalog,
  now: Date,
  timeZone: string,
): Promise<ConversationInterpretation> {
  const request = {
    tools: [],
    responseSchema: DIALOGUE_SCHEMA,
    messages: [
      { role: "system" as const, content: conversationPrompt() },
      ...(asksCurrentPublicFact(stripWake(normalizeUtterance(text))) ? [] : state.turns.slice(-8)).map((turn) => ({
        role: turn.papel === "usuario" ? ("user" as const) : ("assistant" as const),
        content: state.clima && !weatherIsFresh(state.clima, now) && turn.texto === state.clima.resumo
          ? "A previsão anterior expirou. Consulte novamente antes de afirmar o clima atual."
          : turn.texto.slice(0, 700),
      })),
      {
        role: "user" as const,
        content: JSON.stringify(interpretationPayload(domain, state, text, catalog, now, timeZone)),
      },
    ],
  };
  // Repair only interpretation, before executing anything. Never retry effects.
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await provider.complete(request);
    try { return parseInterpretation(result); } catch (error) {
      if (!(error instanceof DialogueContractError) || attempt === 1) throw error;
      request.messages.push({ role: "user", content: 'A resposta anterior não cumpriu o contrato. Retorne somente um objeto JSON com etapas válidas, sem ferramentas externas. Se não tiver certeza, use esclarecer.' });
    }
  }
  throw new DialogueContractError();
}

export function parseInterpretation(result: { toolCalls: unknown[]; content: string | null; model: string }): ConversationInterpretation {
  if (result.toolCalls.length || !result.content || result.content.length > 12000) {
    throw new DialogueContractError();
  }
  let value: unknown;
  try {
    value = JSON.parse(result.content) as unknown;
  } catch (error) {
    if (error instanceof DialogueContractError) {
      throw error;
    }
    throw new DialogueContractError();
  }
  if (!value || typeof value !== "object") {
    throw new DialogueContractError();
  }
  const record = value as Record<string, unknown>;
  const etapas = parseStages(record);
  if (etapas.length === 0 || etapas.length > 4) {
    throw new DialogueContractError();
  }
  const exclusive = etapas.some(item => ["delegar", "confirmar", "recusar", "tarefas", "capacidades", "encerrar", "esclarecer"].includes(item.tipo));
  if (exclusive && etapas.length !== 1) throw new DialogueContractError("exclusive");
  return { etapas, modelo: result.model || null };
}

function parseStages(record: Record<string, unknown>): DialogueStage[] {
  if (Array.isArray(record.etapas)) {
    if (Object.keys(record).some(key => key !== "etapas")) throw new DialogueContractError();
    return record.etapas.map(item => {
      const parsed = parseStage(item);
      if (parsed.length !== 1) throw new DialogueContractError();
      return parsed[0]!;
    });
  }
  if ((record.kind === "reply" || record.kind === "end") && typeof record.text === "string") {
    const texto = record.text.trim();
    if (!texto || texto.length > 700) {
      return [];
    }
    return [{ tipo: record.kind === "end" ? "encerrar" : "responder", texto }];
  }
  if (record.kind === "clarify" && typeof record.text === "string") {
    const texto = record.text.trim();
    if (!texto || texto.length > 400) {
      return [];
    }
    const hipotese = typeof record.hipotese === "string" && record.hipotese.trim() ? record.hipotese.trim().slice(0, 240) : null;
    return [{ tipo: "esclarecer", texto, hipotese }];
  }
  if (record.kind === "context" && typeof record.contexto === "string") {
    return [{ tipo: "recuperar", contextos: [record.contexto], consulta: "" }];
  }
  if (record.kind === "request" && typeof record.action === "string" && typeof record.value === "string" && record.value.length <= 1000) {
    return [{ tipo: "ferramenta", acao: record.action, valor: record.value }];
  }
  return [];
}

function parseStage(value: unknown): DialogueStage[] {
  if (!value || typeof value !== "object") {
    return [];
  }
  const stage = value as Record<string, unknown>;
  const keys: Record<string, string[]> = {
    responder: ["tipo", "texto"], encerrar: ["tipo", "texto"], esclarecer: ["tipo", "texto", "hipotese"],
    recuperar: ["tipo", "contextos", "consulta"], ferramenta: ["tipo", "acao", "valor", "contexto"],
    capacidades: ["tipo", "acao"], delegar: ["tipo", "objetivo", "us", "modo"],
    confirmar: ["tipo", "propostaId"], recusar: ["tipo"], tarefas: ["tipo"],
  };
  if (typeof stage.tipo !== "string" || !keys[stage.tipo] || Object.keys(stage).some(key => !keys[stage.tipo as string]!.includes(key))) return [];
  if (stage.tipo === "recusar" || stage.tipo === "tarefas") return [{ tipo: stage.tipo }];
  if (stage.tipo === "confirmar" && typeof stage.propostaId === "string" && stage.propostaId.length <= 80) return [{ tipo: "confirmar", propostaId: stage.propostaId }];
  if (stage.tipo === "capacidades" && typeof stage.acao === "string" && stage.acao.length <= 80) return [{ tipo: "capacidades", acao: stage.acao }];
  if (stage.tipo === "delegar" && ["review", "completude", "criterios", "tecnica"].includes(String(stage.objetivo)) && ["solicitar", "propor", "corrigir", "repetir"].includes(String(stage.modo)) && Array.isArray(stage.us) && stage.us.length <= 10 && stage.us.every(id => typeof id === "string" && /^[1-9]\d{0,8}$/.test(id))) {
    return [{ tipo: "delegar", objetivo: stage.objetivo as "review" | "completude" | "criterios" | "tecnica", us: [...new Set(stage.us as string[])], modo: stage.modo as "solicitar" | "propor" | "corrigir" | "repetir" }];
  }
  if (stage.tipo === "responder" || stage.tipo === "encerrar") {
    if (typeof stage.texto !== "string" || !stage.texto.trim() || stage.texto.length > 700) {
      return [];
    }
    return [{ tipo: stage.tipo, texto: stage.texto.trim() }];
  }
  if (stage.tipo === "esclarecer" && typeof stage.texto === "string" && stage.texto.trim() && stage.texto.length <= 400) {
    const hipotese = typeof stage.hipotese === "string" && stage.hipotese.trim() ? stage.hipotese.trim().slice(0, 240) : null;
    return [{ tipo: "esclarecer", texto: stage.texto.trim(), hipotese }];
  }
  if (stage.tipo === "recuperar" && Array.isArray(stage.contextos)) {
    if (stage.contextos.length > 3 || stage.contextos.some(item => typeof item !== "string" || !/^[a-z][a-z0-9-]{1,31}$/.test(item))) return [];
    const contextos = stage.contextos as string[];
    const consulta = typeof stage.consulta === "string" ? stage.consulta.slice(0, 200) : "";
    return [{ tipo: "recuperar", contextos, consulta }];
  }
  if (stage.tipo === "ferramenta" && typeof stage.acao === "string") {
    if (stage.contexto !== undefined && stage.contexto !== null && (typeof stage.contexto !== "string" || !/^[a-z][a-z0-9-]{1,31}$/.test(stage.contexto))) return [];
    const contexto = stage.contexto !== undefined ? { contexto: stage.contexto as string | null } : {};
    // Agenda aceita o valor em texto do schema atual e o objeto {dominio, filtro} já usado pelo runtime.
    if (stage.acao === "agenda" && stage.valor && typeof stage.valor === "object" && !Array.isArray(stage.valor)) {
      return [{ tipo: "ferramenta", acao: "agenda", valor: "", parametros: stage.valor as Record<string, unknown>, ...contexto }];
    }
    if (typeof stage.valor === "string" && stage.valor.length <= 1000) {
      return [{ tipo: "ferramenta", acao: stage.acao, valor: stage.valor, ...contexto }];
    }
  }
  return [];
}

