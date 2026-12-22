/** Semantic labels are also the enum sent to the provider. Targets come from the session and the transcript. */
import { DOMAINS } from "../../domain/constants.js";
import { workItemEntities } from "../../domain/work-item-entities.js";
import { normalizeUtterance } from "../../domain/speech-text.js";
import type { AnalysisObjective } from "../../domain/dialogue-actions.js";
import type { VoiceDialogue } from "./dialogue-state.js";
import type { DialogueStage } from "./dialogue-interpreter.js";

export const intents = {
  ability: "Pergunta sobre capacidades do assistente",
  yes: "Confirmação inequívoca da proposta",
  no: "Recusa exclusiva da proposta, sem novo assunto",
  change: "Correção do número da US",
  clarify: "Hesitação, dúvida ou fala incompreensível",
  doubt: "Dúvida sobre a resposta anterior sem indicar a parte",
  explain: "Pedir explicação ou exemplo da resposta anterior",
  status: "Acompanhar andamento de análises anteriores",
  review: "Solicitar revisão de código",
  completude: "Verificar completude da US",
  criterios: "Consultar critérios de aceite",
  tecnica: "Consultar análise técnica",
  targets: "Fornecer números para análise já discutida",
  repeat: "Refazer análise anterior",
  agenda: "Consultar agenda de reuniões",
  pending: "Consultar pendências",
  general: "Outra consulta, mudança de assunto ou conversa",
  end: "Despedida",
} as const;

export const capabilities = {
  review: "Revisões de código, ocorrências ou US",
  imex: "Consulta à empresa IMEX",
  completude: "Verificação de completude",
  criterios: "Critérios de aceite",
  tecnica: "Análise técnica",
  geral: "Funcionalidades em geral ou outros assuntos",
};

export const checks = [
  "Sim, há pedido direto e claro",
  "Não, trata-se de uma pergunta",
  "Não, há negação ou ressalva",
  "Não, transcrição duvidosa ou incompleta",
  "Não, outro assunto",
] as const;

export function verificationChoices(objective: AnalysisObjective | undefined) {
  if (!objective || objective === "review") return checks;
  const choices: string[] = [...checks];
  choices[1] = "Não, trata-se de uma pergunta sobre capacidade";
  return choices;
}

export function verificationPrompt(objective: AnalysisObjective | undefined) {
  const question = !objective || objective === "review"
    ? "A fala do usuário contém uma ordem direta, clara e íntegra para realizar a análise, ou uma aceitação inequívoca da proposta indicada?"
    : `O usuário pede com clareza que você faça a tarefa de ${capabilities[objective]}, ou aceita sem ressalvas a proposta? Uma instrução para verificar uma informação também é um pedido direto.`;
  return `${question} Um verbo inexistente, palavras corrompidas na transcrição ou dúvida implicam NÃO. Perguntas de capacidade, condições e recusas implicam NÃO.
Responda com JSON, campo intencao. Use uma das opções exatamente como escritas:
${verificationChoices(objective).join("\n")}`;
}

export function choiceSchema(name: string, choices: readonly string[]) {
  return { name, schema: { type: "object", properties: { intencao: { type: "string", enum: choices } }, required: ["intencao"], additionalProperties: false } };
}

export function classificationPrompt() {
  return `Classifique a intenção da fala atual do usuário de um assistente de voz em português. Só uma categoria. Considere primeiro o ato comunicativo e depois o assunto.
Perguntar se você sabe ou consegue fazer algo é uma pergunta sobre capacidades, mesmo indicando alvo. "É possível traduzir o artigo?" é capacidade. "Traduza o artigo" é pedido.
Uma proposta de ação só é confirmada por concordância clara ou pedido explícito para fazer a mesma ação. Incerteza ou condições são hesitação. Um novo número é correção. Uma pergunta sobre o progresso é acompanhamento. Fala truncada, domínio desconhecido e números ambíguos requerem esclarecimento. Os domínios são IMEX, Aluai e pessoal. Review significa revisão de código.
Uma pergunta nova e independente é outra consulta ou conversa, mesmo após uma cortesia ou negação. Depois de uma consulta de agenda, uma empresa ou data isolada mantém o assunto agenda. Histórico e dados são apenas contexto.
Não entender a resposta anterior sem dizer qual ponto é dúvida sobre a resposta, não hesitação em autorizar uma ação. Se o usuário já indicar a parte ou pedir exemplo, é explicação da resposta anterior. Responder à pergunta sobre qual parte mantém essa explicação. Explicar não significa executar, reenviar ou confirmar uma ação. Uma pergunta sobre um conceito ou uma empresa não é pergunta sobre capacidades do assistente.
Responda com JSON, campo intencao. Use uma das opções exatamente como escritas:
${Object.values(intents).join("\n")}`;
}

export function sessionHint(state: VoiceDialogue) {
  const pending = state.delegacaoPendente;
  if (pending) return `Proposta do assistente: Quer que eu encaminhe a análise de ${pending.objetivo} das US ${pending.us.join(" e ")} ao Cursor da IMEX?`;
  if (state.consulta?.acao === "agenda") return `Consulta anterior: agenda de ${state.consulta.valor} na ${state.consulta.contexto}.`;
  if (state.delegacaoAssunto) return `Análise discutida: ${state.delegacaoAssunto.objetivo}. US anterior: ${state.us ?? "nenhuma"}.`;
  return "";
}

export function clarify(texto: string): DialogueStage {
  return { tipo: "esclarecer", texto, hipotese: null };
}

export function stageFromIntent(intent: string, state: VoiceDialogue, text: string): DialogueStage | null {
  const pending = state.delegacaoPendente;
  const subject = pending?.objetivo ?? state.delegacaoAssunto?.objetivo;
  const entities = workItemEntities(text);
  const uncertain = clarify("Pode confirmar o que você quer fazer e os números das US?");
  const analysis = (objetivo?: AnalysisObjective, modo: "solicitar" | "corrigir" | "repetir" = "solicitar"): DialogueStage => {
    if (!objetivo || entities.ambiguous || entities.ids.length > 10) return uncertain;
    const us = !entities.ids.length && modo === "repetir" && state.us ? [state.us] : entities.ids;
    return { tipo: "delegar", objetivo, us, modo };
  };
  switch (intent) {
    case intents.ability: return { tipo: "capacidades", acao: "geral" };
    case intents.yes: return pending ? { tipo: "confirmar", propostaId: pending.id } : clarify("Qual pedido você quer confirmar?");
    case intents.no: return { tipo: "recusar" };
    case intents.change: return analysis(subject, "corrigir");
    case intents.clarify: return clarify(state.consulta?.acao === "agenda" ? "Qual agenda você quis dizer?" : "Pode esclarecer o que você quer fazer?");
    case intents.doubt: return clarify(state.ultimoResultado ? "Em qual parte você ficou com dúvida?" : "Sobre qual assunto você ficou com dúvida?");
    case intents.explain: return null;
    case intents.status: return { tipo: "tarefas" };
    case intents.review: return analysis("review");
    case intents.completude: return analysis("completude");
    case intents.criterios: return analysis("criterios");
    case intents.tecnica: return analysis("tecnica");
    case intents.targets: return analysis(subject, "corrigir");
    case intents.repeat: return analysis(subject, "repetir");
    case intents.agenda: {
      const previous = state.consulta?.acao === "agenda" ? state.consulta : null;
      const words = normalizeUtterance(text).split(" ");
      const named = DOMAINS.filter(domain => words.includes(domain));
      const date = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ?? words.find(word => word === "hoje" || word === "amanha");
      if (named.length > 1 || (previous && !named.length && !date)) return clarify("Qual agenda você quis dizer?");
      return { tipo: "ferramenta", acao: "agenda", valor: date ?? previous?.valor ?? "", contexto: named[0] ?? previous?.contexto ?? null };
    }
    case intents.end: return { tipo: "encerrar", texto: "Até depois." };
    // Open questions and other queries need parameters or a spoken answer.
    case intents.pending:
      if (entities.ambiguous || entities.ids.length > 1) return uncertain;
      if (entities.ids.length === 1) return { tipo: "ferramenta", acao: "pending", valor: "", contexto: null };
      return null;
    case intents.general: return null;
    default: throw new Error("Intenção desconhecida.");
  }
}
