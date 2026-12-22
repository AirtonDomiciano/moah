/** The only model interpretation entry point for voice and transcribed text. */
import type { Domain } from "../../domain/constants.js";
import type { LlmCompletion, LlmCompletionRequest, LlmProvider } from "../../domain/llm.js";
import { normalizeUtterance, stripWake } from "../../domain/speech-text.js";
import type { VoiceDialogue } from "../voice/voice-dialogue.js";
import { contextsCited, type ContextCatalog } from "./context-catalog.js";
import { conversationPrompt, interpretationPayload, asksCurrentPublicFact } from "./dialogue-context.js";
import { capabilities, verificationChoices, choiceSchema, clarify, classificationPrompt, intents, sessionHint, stageFromIntent, verificationPrompt } from "./dialogue-intents.js";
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

export type ConversationInterpretation = { etapas: DialogueStage[]; modelo: string | null; somenteExplicacao?: boolean };

const string = { type: "string" };
function object(properties: Record<string, unknown>) {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}
const stage = (tipo: string, fields: Record<string, unknown> = {}) => object({ tipo: { const: tipo }, ...fields });
export const DIALOGUE_SCHEMA = choiceSchema("moah_intent", Object.values(intents));
const RESPONSE_SCHEMA = {
  name: "moah_dialogue",
  schema: object({ etapas: { type: "array", minItems: 1, maxItems: 4, items: { anyOf: [
    stage("responder", { texto: string }), stage("encerrar", { texto: string }),
    stage("esclarecer", { texto: string, hipotese: { type: ["string", "null"] } }),
    stage("recuperar", { contextos: { type: "array", maxItems: 3, items: string }, consulta: string }),
    stage("ferramenta", { acao: { enum: ["clock", "agenda", "pending", "checkpoint", "summary", "day", "yogurt", "reminder", "weather", "web"] }, valor: string, contexto: { type: ["string", "null"] } }),
  ] } } }),
};

/** Classify the speech act before preparing a reply or checking a potential delegation. */
export async function interpretConversation(
  provider: LlmProvider,
  domain: Domain,
  state: VoiceDialogue,
  text: string,
  catalog: ContextCatalog,
  now: Date,
  timeZone: string,
): Promise<ConversationInterpretation> {
  const normalized = stripWake(normalizeUtterance(text));
  const fresh = asksCurrentPublicFact(normalized);
  // Limit background context to a presence bit. A named domain takes precedence.
  const focused = contextsCited(normalized, catalog).length > 0 || normalized.split(" ").includes("pessoal");
  const tracking = state.tarefas?.length && !focused ? "Há tarefas monitoradas nesta sessão.\n" : "";
  const lastReply = state.turns.filter(turn => turn.papel === "moah").at(-1)?.texto;
  const hint = fresh ? "" : tracking + sessionHint(state) + (lastReply ? `\nResposta anterior do assistente (contexto, não autorização): ${lastReply.slice(0, 700)}` : "");
  const speech = `${hint}\nFala atual do usuário: ${text.slice(0, 2000)}`;
  let repaired = false;
  let explaining = false;
  async function infer<T>(request: LlmCompletionRequest, decode: (result: LlmCompletion) => T): Promise<T> {
    const result = await provider.complete(request);
    try { return decode(result); } catch (error) {
      if (!(error instanceof DialogueContractError) || repaired) throw error;
      repaired = true;
      request.messages.push({ role: "user", content: "Resposta inválida. Responda somente com o JSON solicitado, respeitando o esquema." });
      return decode(await provider.complete(request));
    }
  }
  // A fresh topic must not inherit an unconfirmed action or its identifier.
  const context = state.delegacaoPendente ? { ...state, turns: [], assunto: null, us: null, delegacaoPendente: null, delegacaoAssunto: null, ultimoResultado: null } : state;
  const payload = interpretationPayload(domain, context, text, catalog, now, timeZone);
  const history = (fresh ? [] : context.turns.slice(-8)).map(turn => ({
    role: turn.papel === "usuario" ? ("user" as const) : ("assistant" as const),
    content: state.clima && !weatherIsFresh(state.clima, now) && turn.texto === state.clima.resumo
      ? "A previsão anterior expirou. Consulte novamente antes de afirmar o clima atual."
      : turn.texto.slice(0, 700),
  }));
  const first = await infer({
    tools: [], responseSchema: DIALOGUE_SCHEMA,
    messages: [{ role: "system", content: classificationPrompt() }, { role: "user", content: speech }],
  }, result => {
    const record = parseObject(result);
    // Compatibility with providers implementing the original validated stage contract.
    if (!("intencao" in record)) return parseInterpretation(result);
    const intent = readChoice(record, Object.values(intents));
    explaining = intent === intents.explain;
    if (intent === intents.ability) return { etapas: [], modelo: result.model };
    const stage = stageFromIntent(intent, state, text);
    return stage ? { etapas: [stage], modelo: result.model, ...(intent === intents.doubt ? { somenteExplicacao: true } : {}) } : null;
  });
  if (first?.etapas[0]?.tipo === "recusar") {
    const choices = ["Desistir ou recusar", "Iniciar outro assunto"];
    const intent = await infer({
      tools: [], responseSchema: choiceSchema("moah_refusal", choices),
      messages: [
        { role: "system", content: "O usuário quer desistir de algo ou iniciar outro assunto? Se ele introduzir um novo tema, dê prioridade a ele. Retorne JSON com intencao entre " + choices.join(" ou ") },
        { role: "user", content: text.slice(0, 2000) },
      ],
    }, result => readChoice(parseObject(result), choices));
    if (intent === choices[1]) return { ...first, etapas: [clarify("Vamos mudar de assunto. O que você quer saber?")] };
    return first;
  }
  if (!first) {
    return infer({
      tools: [], responseSchema: RESPONSE_SCHEMA,
      messages: [{ role: "system", content: conversationPrompt() }, ...history, { role: "user", content: JSON.stringify(payload) }],
    }, result => {
      const plan = parseInterpretation(result);
      // Explaining an earlier answer cannot authorize a tool or another action.
      if (explaining && (plan.etapas.length !== 1 || plan.etapas.some(stage => stage.tipo !== "responder" && stage.tipo !== "esclarecer"))) throw new DialogueContractError();
      if (plan.etapas.some(stage => ["delegar", "confirmar", "tarefas", "recusar"].includes(stage.tipo) || (stage.tipo === "ferramenta" && stage.acao === "review"))) throw new DialogueContractError();
      return { ...plan, ...(explaining ? { somenteExplicacao: true } : {}) };
    });
  }
  if (!first.etapas.length) {
    const choices = Object.values(capabilities);
    const topic = await infer({
      tools: [], responseSchema: choiceSchema("moah_capability", choices),
      messages: [
        { role: "system", content: `Sobre qual capacidade do assistente é a pergunta? Consultas à empresa IMEX pertencem à integração IMEX. Se a pergunta não especifica um tema, use funcionalidades em geral. Responda JSON com intencao entre:\n${choices.join("\n")}` },
        { role: "user", content: text.slice(0, 2000) },
      ],
    }, result => readChoice(parseObject(result), choices));
    const acao = Object.keys(capabilities)[choices.indexOf(topic)]!;
    return { ...first, etapas: [{ tipo: "capacidades", acao }] };
  }
  const stage = first.etapas[0]!;
  if (stage.tipo === "confirmar" || (stage.tipo === "delegar" && stage.modo === "solicitar" && stage.us.length)) {
    const checks = verificationChoices(stage.tipo === "confirmar" ? undefined : stage.objetivo);
    const check = await infer({
      tools: [], responseSchema: choiceSchema("moah_check", checks),
      messages: [
        { role: "system", content: verificationPrompt(stage.tipo === "confirmar" ? undefined : stage.objetivo) },
        { role: "user", content: speech },
      ],
    }, result => readChoice(parseObject(result), checks));
    if (check !== checks[0]) {
      const safe: DialogueStage = stage.tipo === "delegar" && check === checks[3] ? { ...stage, modo: "propor" }
        : check === checks[1] ? { tipo: "capacidades", acao: stage.tipo === "delegar" ? stage.objetivo : "review" }
        : clarify("Pode esclarecer o que você quer fazer? Nenhuma análise foi enviada.");
      return { ...first, etapas: [safe] };
    }
  }
  return first;
}

function readChoice(record: Record<string, unknown>, choices: readonly string[]): string {
  if (Object.keys(record).length !== 1 || typeof record.intencao !== "string" || !choices.includes(record.intencao)) throw new DialogueContractError();
  return record.intencao;
}

type Response = Pick<LlmCompletion, "content" | "toolCalls" | "model">;
function parseObject(result: Response): Record<string, unknown> {
  if (result.toolCalls.length || !result.content || result.content.length > 12000) throw new DialogueContractError();
  let value: unknown;
  try { value = JSON.parse(result.content); } catch { throw new DialogueContractError(); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new DialogueContractError();
  return value as Record<string, unknown>;
}

export function parseInterpretation(result: Response): ConversationInterpretation {
  const record = parseObject(result);
  const etapas = parseStages(record);
  if (etapas.length === 0 || etapas.length > 4) {
    throw new DialogueContractError();
  }
  const exclusive = etapas.some(item => (item.tipo === "ferramenta" && ["review", "reminder", "weather", "agenda"].includes(item.acao)) || ["responder", "delegar", "confirmar", "recusar", "tarefas", "capacidades", "encerrar", "esclarecer"].includes(item.tipo));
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
  const legacy: Record<string, string[]> = { reply: ["text"], end: ["text"], clarify: ["text", "hipotese"], context: ["contexto"], request: ["action", "value"] };
  const kind = record.kind;
  if (typeof kind !== "string" || !Object.hasOwn(legacy, kind) || Object.keys(record).some(key => key !== "kind" && !legacy[kind]!.includes(key))) return [];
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
  if (typeof stage.tipo !== "string" || !Object.hasOwn(keys, stage.tipo) || Object.keys(stage).some(key => !keys[stage.tipo as string]!.includes(key))) return [];
  if (stage.tipo === "recusar" || stage.tipo === "tarefas") return [{ tipo: stage.tipo }];
  if (stage.tipo === "confirmar" && typeof stage.propostaId === "string" && /^prop_[a-f0-9-]{36}$/.test(stage.propostaId)) return [{ tipo: "confirmar", propostaId: stage.propostaId }];
  if (stage.tipo === "capacidades" && typeof stage.acao === "string" && stage.acao.length <= 80) return [{ tipo: "capacidades", acao: stage.acao }];
  if (stage.tipo === "delegar" && typeof stage.objetivo === "string" && typeof stage.modo === "string" && ["review", "completude", "criterios", "tecnica"].includes(stage.objetivo) && ["solicitar", "propor", "corrigir", "repetir"].includes(stage.modo) && Array.isArray(stage.us) && stage.us.length <= 10 && stage.us.every(id => typeof id === "string" && /^[1-9]\d{0,8}$/.test(id))) {
    return [{ tipo: "delegar", objetivo: stage.objetivo as "review" | "completude" | "criterios" | "tecnica", us: [...new Set(stage.us as string[])], modo: stage.modo as "solicitar" | "propor" | "corrigir" | "repetir" }];
  }
  if (stage.tipo === "responder" || stage.tipo === "encerrar") {
    if (typeof stage.texto !== "string" || !stage.texto.trim() || stage.texto.length > 700) {
      return [];
    }
    return [{ tipo: stage.tipo, texto: stage.texto.trim() }];
  }
  if (stage.tipo === "esclarecer" && (stage.hipotese === null || typeof stage.hipotese === "string") && typeof stage.texto === "string" && stage.texto.trim() && stage.texto.length <= 400) {
    const hipotese = typeof stage.hipotese === "string" && stage.hipotese.trim() ? stage.hipotese.trim().slice(0, 240) : null;
    return [{ tipo: "esclarecer", texto: stage.texto.trim(), hipotese }];
  }
  if (stage.tipo === "recuperar" && typeof stage.consulta === "string" && stage.consulta.length <= 200 && Array.isArray(stage.contextos)) {
    if (stage.contextos.length > 3 || stage.contextos.some(item => typeof item !== "string" || !/^[a-z][a-z0-9-]{1,31}$/.test(item))) return [];
    const contextos = stage.contextos as string[];
    const consulta = stage.consulta;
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
