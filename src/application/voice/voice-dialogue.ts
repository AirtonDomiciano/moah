/** Contexto temporário de uma sessão de voz. Não é a memória persistente. */

import fs from "node:fs";
import { extractWorkItemIds, mayNeedInterpretation, mentionsReview, normalizeUtterance, stripWake } from "../../domain/speech-text.js";
import { asksRepeat, clarifyUnclear, interpretUtterance, isClosingUtterance, isTopicChange, SESSION_FAREWELL } from "./offline-requests.js";
export { interpretUtterance, outboundText, SESSION_FAREWELL } from "./offline-requests.js";
import type { AnalysisTasks } from "../../domain/dialogue-actions.js";
import { isDomain, type Domain } from "../../domain/constants.js";
import type { GoogleConfig, YogurtConfig } from "../../infrastructure/config.js";
import type { YogurtCall } from "../../infrastructure/yogurt/client.js";
import { LlmProviderError } from "../../domain/llm.js";
import type { LlmProvider } from "../../domain/llm.js";
import { beginTurn, recordDialogue, telemetryActive } from "../../domain/observability.js";
import { workItemEntities } from "../../domain/work-item-entities.js";
import type { ReviewExecutor, ReviewProbe } from "../actions/review-delegation.js";
import { answerSpokenRequest } from "../agenda/day-routine.js";
import { listPending, type WorkLogContext } from "../memory/work-log.js";
import { REMINDER_INCOMPLETE_SPEECH, parseLocalReminder } from "../reminders/index.js";
import {
  AGENDA_DATE_SPEECH,
  AGENDA_FAILURE_SPEECH,
  AGENDA_UNQUERIED_SPEECH,
  agendaHintFromToolValue,
  answerAgendaQuestion,
  planAgendaTurn,
  statesScheduleFact,
  type AgendaToolHint,
} from "../agenda/agenda-voice.js";
import type { VoiceModelFailure } from "./model-resolution.js";
import {
  contextsCited,
  defaultContextCatalog,
  readContexts,
  toolAllowed,
  toolSpec,
  type ContextCatalog,
} from "../conversation/context-catalog.js";
import { isInstantClockRequest, resolveVoiceIntent, VOICE_COMMAND_UNAVAILABLE_SPEECH, type VoiceRequestResult } from "./voice-request.js";

import { asksCurrentPublicFact, claimsFreshFact } from "../conversation/dialogue-context.js";
import { asksWeather, answerWeather, weatherIsFresh } from "../agenda/weather-dialogue.js";
import { completenessIntent } from "../../domain/completeness.js";

import { DialogueContractError, interpretConversation, type ConversationInterpretation, type DialogueStage } from "../conversation/dialogue-interpreter.js";

import { emptyDialogue, cloneDialogue, parseDialogue, finish, pushTurn, type VoiceDialogue } from "../conversation/dialogue-state.js";
import { applyDelegation, dispatchAnalyses } from "../actions/dialogue-delegation.js";
export { emptyDialogue } from "../conversation/dialogue-state.js";
export type { VoiceDialogue } from "../conversation/dialogue-state.js";
export { normalizeUtterance };

export function readDialogueFile(file: string): VoiceDialogue {
  if (!fs.existsSync(file)) {
    return emptyDialogue();
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    return parseDialogue(parsed);
  } catch {
    return emptyDialogue();
  }
}

export function writeDialogueFile(file: string, state: VoiceDialogue): void {
  fs.writeFileSync(file, `${JSON.stringify(state)}\n`, { encoding: "utf8", mode: 0o600 });
}

export async function executeDialogueTurn(input: {
  context: WorkLogContext;
  domain: Domain;
  text: string;
  state: VoiceDialogue;
  google: GoogleConfig;
  provider: LlmProvider | null;
  modeloFalha?: VoiceModelFailure | null;
  catalogo?: ContextCatalog;
  cidadeClima?: string | null;
  yogurt?: YogurtConfig;
  yogurtReader?: YogurtCall;
  fetchImpl?: typeof fetch;
  review?: { probe: ReviewProbe; executor: ReviewExecutor } | null;
  tasks?: AnalysisTasks;
  agendaDomains?: readonly Domain[];
  onInterpretation?: (stages: readonly DialogueStage[]) => void;
}): Promise<VoiceRequestResult & { conversa: "aberta" | "encerrada"; dialogo: VoiceDialogue }> {
  if (telemetryActive()) beginTurn();
  const started = Date.now();
  const trace = {
    origem: "deterministico" as "modelo" | "deterministico",
    decisao: "comando",
    etapa: input.provider ? "deterministico" : (input.modeloFalha?.etapa ?? "provedor"),
    categoria: (input.provider ? null : (input.modeloFalha?.categoria ?? "modelo_indisponivel")) as string | null,
    modelo: input.provider?.model ?? null,
    consultaAgenda: "nao",
    resultadoAgenda: "nenhuma",
    quantidade: null as number | null,
    codigoTransporte: null as string | null,
    interpretacaoMs: 0,
    execucaoMs: 0,
    ferramenta: null as string | null,
    contexto: input.domain as string,
    confirmacao: false,
    intencao: null as string | null,
  };
  const text = input.text;
  let session = input.state.dominio && input.state.dominio !== input.domain ? emptyDialogue() : cloneDialogue(input.state);
  session.dominio = input.domain;
  try {
    const normalized = stripWake(normalizeUtterance(text));
    if (!input.provider) {
      session.delegacaoAssunto = null;
      session.delegacaoPendente = null;
      session.propostaGeral = null;
    }
    if (!input.provider && workItemEntities(text).ambiguous) {
      const speak = "Pode dizer o número completo da US?";
      return finish({ status: "ambiguous", terminal: speak, speak, tool: null }, session, "aberta");
    }
    const completeness = !input.provider ? completenessIntent(text, session) : null;
    if (completeness) {
      trace.decisao = "completude";
      trace.ferramenta = "analisar_completude_us";
      trace.etapa = "ferramenta";
      trace.categoria = null;
      if (input.domain !== "imex") {
        const speak = "A análise de aceite fica na sessão imex.";
        return finish({ status: "denied", terminal: speak, speak, tool: null }, session, "aberta");
      }
      session = {
        ...session,
        assunto: "aceite-us",
        proposta: null,
        propostaGeral: null,
        esclarecimento: null,
        us: completeness.us,
        pergunta: completeness.us ? null : "us",
      };
      if (!completeness.us) {
        const question = "Qual é o número da US que você quer conferir?";
        return finish({ status: "ambiguous", terminal: question, speak: question, tool: null }, pushTurn(session, text, null), "aberta");
      }
      return await dispatchAnalyses(input, pushTurn(session, text, null), [completeness.us], "completude", asksRepeat(normalized));
    }
    if (isClosingUtterance(normalized)) {
      trace.decisao = "encerrar";
      trace.etapa = "deterministico";
      trace.categoria = null;
      return { status: "ok", terminal: SESSION_FAREWELL, speak: SESSION_FAREWELL, tool: null, conversa: "encerrada", dialogo: emptyDialogue() };
    }

    if (asksWeather(normalized) || (session.aguardandoCidade && !isClosingUtterance(normalized) && /^[\p{L} ,.-]{2,80}$/u.test(text.trim()) && !/\b(obrigad[oa]|valeu|explica|quero|nao|deixa|esquece|horas|revisar|api|amanha)\b/.test(normalized))) {
      trace.decisao = "clima";
      trace.ferramenta = "consultar_clima";
      trace.etapa = "ferramenta";
      trace.categoria = null;
      const result = await weatherTurn(input, session, text);
      trace.categoria = result.status === "unavailable" ? "clima_indisponivel" : null;
      return result;
    }
    session.aguardandoCidade = false;
    if (isInstantClockRequest(normalized)) {
      session.consulta = null;
      session.proposta = null;
      // Exact, local clock requests do not need model interpretation. Treat
      // them as a topic change and discard pending conversational proposals.
      session.propostaGeral = null;
      session.delegacaoPendente = null;
      session.delegacaoAssunto = null;
      session.esclarecimento = null;
      session.assunto = null;
      trace.decisao = "relogio";
      trace.etapa = "deterministico";
      trace.categoria = null;
      const deterministic = await runDeterministic(input, session, text, null);
      trace.decisao = deterministic.decisao;
      trace.ferramenta = deterministic.result.tool;
      return deterministic.result;
    }
    if (asksCurrentPublicFact(normalized)) {
      session.proposta = null;
      session.propostaGeral = null;
      if (session.assunto === "review") {
        session.assunto = null;
      }
    }
    if (!normalized) {
      trace.decisao = "escuta";
      trace.etapa = "entrada";
      trace.categoria = null;
      return finish({ status: "ok", terminal: "Estou ouvindo.", speak: "Estou ouvindo.", tool: null }, session, "aberta");
    }
    if (input.provider) {
      let interpretation: ConversationInterpretation | null = null;
      const interpretationStarted = Date.now();
      try {
        interpretation = await interpretConversation(input.provider, input.domain, session, text, input.catalogo ?? defaultContextCatalog(), input.context.now(), input.context.timeZone);
        session.falhaModelo = null;
        trace.modelo = interpretation.modelo ?? trace.modelo;
      } catch (error) {
        const contrato = error instanceof DialogueContractError;
        trace.origem = "deterministico";
        trace.categoria = contrato ? "contrato_invalido" : error instanceof LlmProviderError ? (error.httpStatus ? `${error.category}_${error.httpStatus}` : error.category) : "falha_inferencia";
        trace.codigoTransporte = error instanceof LlmProviderError ? error.transportCode ?? null : null;
        trace.etapa = contrato ? "contrato" : "inferencia";
        // A failed interpretation cannot authorize a new or pending action.
        // The offline parser is only for turns without a configured provider;
        // falling through here could dispatch an explicit review on model failure.
        trace.decisao = "degradado";
        session.falhaModelo = trace.categoria;
        const speak = degradationSpeech(trace.categoria);
        return finish({ status: "unavailable", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta");
      } finally {
        trace.interpretacaoMs = Date.now() - interpretationStarted;
      }
      if (interpretation) {
        const first = interpretation.etapas[0]!;
        trace.intencao = first.tipo === "delegar" ? first.objetivo : first.tipo;
        input.onInterpretation?.(structuredClone(interpretation.etapas));
        const executionStarted = Date.now();
        try {
          const applied = await applyConversation(input, cloneDialogue(session), text, normalized, interpretation);
          trace.execucaoMs = Date.now() - executionStarted;
          trace.origem = applied.origem ?? "modelo";
          trace.decisao = applied.decisao;
          trace.etapa = applied.etapa ?? (applied.result.tool ? "ferramenta" : "inferencia");
          trace.ferramenta = applied.result.tool;
          trace.contexto = ["delegar", "tarefas", "autorizar"].includes(applied.decisao) ? "imex" : applied.result.dialogo.consulta?.contexto ?? input.domain;
          trace.confirmacao = Boolean(applied.result.dialogo.delegacaoPendente || applied.result.dialogo.propostaGeral);
          trace.categoria = applied.result.status === "unavailable" ? "capacidade_indisponivel" : applied.result.status === "denied" ? "acesso_negado" : null;
          if (applied.agenda) {
            trace.consultaAgenda = applied.agenda.consultou ? "sim" : "nao";
            trace.resultadoAgenda = applied.agenda.resultado;
            trace.quantidade = applied.agenda.quantidade;
          }
          return applied.result;
        } catch (error) {
          if (!(error instanceof DialogueContractError)) {
            throw error;
          }
          trace.origem = "deterministico";
          trace.decisao = "degradado";
          trace.categoria = "contrato_invalido";
          trace.etapa = "contrato";
          session.falhaModelo = trace.categoria;
          const speak = degradationSpeech(trace.categoria);
          return finish({ status: "unavailable", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta");
        }
      }
    }
    const deterministic = await runDeterministic(input, session, text, trace.categoria);
    trace.decisao = deterministic.decisao;
    trace.etapa = deterministic.etapa ?? trace.etapa;
    trace.ferramenta = deterministic.result.tool;
    if (deterministic.agenda) {
      trace.consultaAgenda = deterministic.agenda.consultou ? "sim" : "nao";
      trace.resultadoAgenda = deterministic.agenda.resultado;
      trace.quantidade = deterministic.agenda.quantidade;
    }
    return deterministic.result;
  } catch {
    trace.categoria = "falha_interna";
    trace.etapa = "execucao";
    const speak = "Não consegui concluir este pedido. Podemos consultar o estado antes de tentar novamente.";
    return finish({ status: "unavailable", terminal: speak, speak, tool: null }, session, "aberta");
  } finally {
    try {
      recordDialogue({
        origin: trace.origem,
        decision: trace.decisao,
        etapa: trace.etapa,
        category: trace.categoria,
        provider: input.provider?.id ?? null,
        model: trace.modelo,
        durationMs: Date.now() - started,
        agenda: trace.consultaAgenda,
        domain: input.domain,
      });
    } catch {
      // A telemetria não altera a resposta já decidida.
    }
    if (process.env.MOAH_DIALOGUE_DIAGNOSTICS === "1" || trace.categoria !== null) {
      const linha: Record<string, unknown> = {
        evento: "dialogo",
        origem: trace.origem,
        decisao: trace.decisao,
        provedor: input.provider?.id ?? null,
        modelo: trace.modelo && /^[a-zA-Z0-9.:_-]{1,80}$/.test(trace.modelo) ? trace.modelo : null,
        duracaoMs: Date.now() - started,
        etapa: trace.etapa,
        categoria: trace.categoria,
        consultaAgenda: trace.consultaAgenda,
        resultadoAgenda: trace.resultadoAgenda,
        ...(process.env.MOAH_DIALOGUE_DIAGNOSTICS === "1" ? { intencao: trace.intencao ?? trace.decisao, interpretacaoMs: trace.interpretacaoMs, execucaoMs: trace.interpretacaoMs ? trace.execucaoMs : Date.now() - started, ferramenta: trace.ferramenta, contexto: trace.contexto, confirmacao: trace.confirmacao } : {}),
        ...(trace.codigoTransporte ? { codigoTransporte: trace.codigoTransporte } : {}),
      };
      if (trace.quantidade !== null) {
        linha.quantidade = trace.quantidade;
      }
      process.stderr.write(`${JSON.stringify(linha)}\n`);
    }
  }
}

function pendingOfWorkItem(context: WorkLogContext, domain: Domain, us: string): VoiceRequestResult {
  const actions = listPending(context, { domain, project: null, status: "pendente" });
  const matches = new RegExp(`(?<![0-9])${us}(?![0-9])`);
  const matched = actions.filter((item) => matches.test(`${item.action.description} ${item.project ?? ""}`));
  if (matched.length === 0) {
    const speak = `Não há pendências da US ${us}.`;
    return { status: "ok", terminal: speak, speak, tool: "consultar_pendencias" };
  }
  const frases = matched
    .slice(0, 20)
    .map((item) => item.action.description.trim())
    .filter(Boolean)
    .map((line) => (/[.!?…]$/.test(line) ? line : `${line}.`));
  const extra = matched.length > 20 ? " Há mais pendências do que consigo falar agora." : "";
  const speak = `Pendências da US ${us}: ${frases.join(" ")}${extra}`;
  return { status: "ok", terminal: speak, speak, tool: "consultar_pendencias" };
}

function onlyStage<T extends DialogueStage["tipo"]>(
  interpretation: ConversationInterpretation,
  tipo: T,
): Extract<DialogueStage, { tipo: T }> | null {
  if (interpretation.etapas.length !== 1) {
    return null;
  }
  const stage = interpretation.etapas[0];
  return stage?.tipo === tipo ? (stage as Extract<DialogueStage, { tipo: T }>) : null;
}

const WEB_SEARCH_LIMIT = "Não tenho pesquisa na internet. Não vou inventar essa informação.";

type SpokenTurn = VoiceRequestResult & { conversa: "aberta" | "encerrada"; dialogo: VoiceDialogue };

interface DialogueOutcomePlan {
  result: SpokenTurn;
  decisao: string;
  origem?: "modelo" | "deterministico";
  etapa?: string;
  agenda?: { consultou: boolean; resultado: string; quantidade: number | null };
}

async function takeAgendaTurn(
  input: Parameters<typeof executeDialogueTurn>[0],
  session: VoiceDialogue,
  text: string,
  recordUser: boolean,
  model?: AgendaToolHint | null,
): Promise<DialogueOutcomePlan | null> {
  const plan = planAgendaTurn({
    text,
    pending: session.agendaPendente ?? null,
    sessionDomain: input.domain,
    timeZone: input.context.timeZone,
    now: input.context.now(),
    ...(model ? { model } : {}),
  });
  if (plan.action === "none") {
    return null;
  }
  const state = recordUser ? pushTurn(session, text, null) : session;
  state.agendaPendente = plan.pending;
  state.propostaGeral = null;
  if (plan.action === "drop") {
    state.esclarecimento = null;
    const speak = "Tudo bem.";
    return {
      decisao: "resposta",
      origem: "deterministico",
      etapa: "sessao",
      agenda: { consultou: false, resultado: "nenhuma", quantidade: null },
      result: finish({ status: "ok", terminal: speak, speak, tool: null }, state, "aberta"),
    };
  }
  if (plan.action === "ask") {
    state.esclarecimento = { pergunta: plan.speak, hipotese: null };
    return {
      decisao: "esclarecer",
      origem: "deterministico",
      etapa: "sessao",
      agenda: { consultou: false, resultado: "pendente", quantidade: null },
      result: finish({ status: "ok", terminal: plan.speak, speak: plan.speak, tool: null }, state, "aberta"),
    };
  }
  if (plan.action === "deny") {
    state.esclarecimento = null;
    return {
      decisao: "negada",
      origem: "deterministico",
      etapa: "politica",
      agenda: { consultou: false, resultado: "negada", quantidade: null },
      result: finish({ status: "denied", terminal: plan.speak, speak: plan.speak, tool: null }, state, "aberta"),
    };
  }
  state.esclarecimento = null;
  const queried = await answerAgendaQuestion({
    context: input.context,
    domain: input.domain,
    text,
    google: input.google,
    provider: null,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
    resolved: { data: plan.data, label: plan.rotulo },
  });
  const result = queried ?? {
    status: "unavailable" as const,
    terminal: AGENDA_FAILURE_SPEECH,
    speak: AGENDA_FAILURE_SPEECH,
    tool: "consultar_agenda" as const,
  };
  if (result.tool) {
    state.assunto = result.tool;
  }
  return {
    decisao: result.status === "ok" ? "pedido" : result.status === "denied" ? "negada" : "falha",
    origem: "deterministico",
    etapa: "ferramenta",
    agenda: result.agenda ?? { consultou: false, resultado: "falha", quantidade: null },
    result: finish(result, state, "aberta"),
  };
}

async function runDeterministic(
  input: Parameters<typeof executeDialogueTurn>[0],
  session: VoiceDialogue,
  text: string,
  categoria: string | null,
): Promise<DialogueOutcomePlan> {
  let decision = interpretUtterance(session, text, { context: input.context, domain: input.domain });
  if (decision.kind === "forward" && !input.provider && !isTopicChange(resolveVoiceIntent(input.context, input.domain, text)) && mayNeedInterpretation(stripWake(normalizeUtterance(input.text)))) {
    decision = clarifyUnclear(text, decision.state);
  }
  if (decision.kind === "end") {
    return {
      decisao: "encerrar",
      result: {
        status: "ok",
        terminal: decision.speak ?? "",
        speak: decision.speak,
        tool: null,
        conversa: "encerrada",
        dialogo: decision.state,
      },
    };
  }
  if (decision.kind === "ask") {
    return {
      decisao: "esclarecer",
      result: {
        status: "ok",
        terminal: decision.speak,
        speak: decision.speak,
        tool: null,
        conversa: "aberta",
        dialogo: decision.state,
      },
    };
  }
  if (decision.kind === "review") {
    return { decisao: "review", result: await dispatchAnalyses(input, decision.state, [decision.us], "review", decision.repetir) };
  }
  if (decision.kind === "pending-us") {
    return { decisao: "pedido", result: finish(pendingOfWorkItem(input.context, input.domain, decision.us), decision.state, "aberta") };
  }
  if (decision.kind === "forward") {
    const planned = await takeAgendaTurn(input, decision.state, decision.text, false);
    if (planned) {
      return planned;
    }
  }
  if (asksCurrentPublicFact(stripWake(normalizeUtterance(decision.text)))) {
    decision.state.proposta = null;
    decision.state.propostaGeral = null;
    return {
      decisao: "limitacao",
      result: finish({ status: "unavailable", terminal: WEB_SEARCH_LIMIT, speak: WEB_SEARCH_LIMIT, tool: null }, decision.state, "aberta"),
    };
  }
  const norm = stripWake(normalizeUtterance(decision.text));
  if ((/(modelo de linguagem|modelo.*indisponivel|conexao.*conversa)/.test(norm) && /^(o que|oque|como|por que|porque)/.test(norm)) || (session.falhaModelo && /^(como assim|por que|porque|o que aconteceu)$/.test(norm))) {
    const speak = "O modelo de linguagem é a parte que interpreta e responde à conversa. A resposta anterior falhou nessa parte da conversa. Podemos tentar novamente.";
    return { decisao: "explicar_falha", result: finish({ status: "ok", terminal: speak, speak, tool: null }, decision.state, "aberta") };
  }
  if (isCapabilityQuestion(norm)) {
    const speak = catalogSpeech(input.domain);
    return {
      decisao: "resposta",
      result: finish({ status: "ok", terminal: speak, speak, tool: null }, decision.state, "aberta"),
    };
  }
  const result = await answerSpokenRequest({
    context: input.context,
    domain: input.domain,
    text: decision.text,
    google: input.google,
    provider: null,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
    ...(input.yogurt ? { yogurt: input.yogurt } : {}),
    ...(input.yogurtReader ? { yogurtReader: input.yogurtReader } : {}),
  });
  const state = decision.state;
  if (result.tool) {
    state.assunto = result.tool;
  }
  if (result.status === "unavailable" && result.tool === null && result.speak === VOICE_COMMAND_UNAVAILABLE_SPEECH) {
    const speak = degradationSpeech(categoria);
    state.falhaModelo = categoria;
    return {
      decisao: "degradado",
      result: finish({ status: "unavailable", terminal: speak, speak, tool: null }, state, "aberta"),
    };
  }
  return { decisao: result.tool || result.status === "ok" ? "pedido" : "comando", result: finish(result, state, "aberta") };
}

async function applyConversation(
  input: Parameters<typeof executeDialogueTurn>[0],
  session: VoiceDialogue,
  text: string,
  normalized: string,
  interpretation: ConversationInterpretation,
): Promise<DialogueOutcomePlan> {
  if (interpretation.somenteExplicacao) {
    const stage = interpretation.etapas[0];
    if (interpretation.etapas.length !== 1 || !stage || (stage.tipo !== "responder" && stage.tipo !== "esclarecer")) throw new DialogueContractError();
    session.esclarecimento = stage.tipo === "esclarecer" ? { pergunta: stage.texto, hipotese: stage.hipotese } : null;
    // Explanation never consumes a proposal, repeats a tool, or changes domains.
    return { decisao: stage.tipo === "esclarecer" ? "esclarecer" : "explicar", result: finish({ status: "ok", terminal: stage.texto, speak: stage.texto, tool: null }, pushTurn(session, text, null), "aberta") };
  }
  if (!interpretation.etapas.some(stage => stage.tipo === "ferramenta" && stage.acao === "agenda") && !onlyStage(interpretation, "esclarecer")) session.consulta = null;
  session.proposta = null;
  const action = await applyDelegation(input, session, text, interpretation);
  if (action) return action;
  if (onlyStage(interpretation, "capacidades")) {
    const speak = catalogSpeech(input.domain, input.catalogo);
    return { decisao: "capacidades", result: finish({ status: "ok", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta") };
  }
  const legacyReview = onlyStage(interpretation, "ferramenta");
  if (legacyReview?.acao === "review") {
    return (await applyDelegation(input, session, text, { modelo: interpretation.modelo, etapas: [{ tipo: "delegar", objetivo: "review", us: extractWorkItemIds(legacyReview.valor), modo: "propor" }] }))!;
  }
  const hint = isOtherCapability(normalized) ? null : agendaHint(interpretation);
  const structuredAgenda = interpretation.etapas.some((etapa) => etapa.tipo === "ferramenta" && etapa.acao === "agenda" && !etapa.parametros && Boolean(etapa.contexto) && etapa.valor.trim().length > 0);
  if (!structuredAgenda) {
    const planned = await takeAgendaTurn(input, session, text, true, hint);
    if (planned) {
      return planned;
    }
  }
  const safeClose = interpretation.etapas.find((etapa): etapa is Extract<DialogueStage, { tipo: "encerrar" }> =>
    etapa.tipo === "encerrar" && !statesScheduleFact(etapa.texto));
  const factual = interpretation.etapas.some((etapa) =>
    (etapa.tipo === "responder" || etapa.tipo === "esclarecer") && statesScheduleFact(etapa.texto));
  if (!structuredAgenda && factual && safeClose) {
    return {
      decisao: "encerrar",
      origem: "deterministico",
      etapa: "sessao",
      agenda: { consultou: false, resultado: "nenhuma", quantidade: null },
      result: {
        status: "ok",
        terminal: safeClose.texto,
        speak: safeClose.texto,
        tool: null,
        conversa: "encerrada",
        dialogo: emptyDialogue(),
      },
    };
  }
  if (!structuredAgenda && factual) {
    session.propostaGeral = null;
    session.esclarecimento = null;
    return {
      decisao: "resposta",
      origem: "deterministico",
      etapa: "politica",
      agenda: { consultou: false, resultado: "nenhuma", quantidade: null },
      result: finish({ status: "ok", terminal: AGENDA_UNQUERIED_SPEECH, speak: AGENDA_UNQUERIED_SPEECH, tool: null }, pushTurn(session, text, null), "aberta"),
    };
  }
  const dialogue = {
    modelo: interpretation.modelo,
    etapas: interpretation.etapas.filter((etapa) => !(etapa.tipo === "ferramenta" && etapa.acao === "agenda" && etapa.parametros)),
  };
  if (dialogue.etapas.length === 0) {
    throw new DialogueContractError();
  }
  const meaning = confirmsMeaning(normalized) && Boolean(session.esclarecimento);
  if (asksCurrentPublicFact(normalized)) {
    session.propostaGeral = null;
    const clarify = onlyStage(dialogue, "esclarecer");
    if (clarify && !claimsFreshFact(clarify.texto)) {
      session.esclarecimento = { pergunta: clarify.texto, hipotese: clarify.hipotese };
      return {
        decisao: "esclarecer",
        result: finish({ status: "ok", terminal: clarify.texto, speak: clarify.texto, tool: null }, pushTurn(session, text, null), "aberta"),
      };
    }
    session.esclarecimento = null;
    return {
      decisao: "limitacao",
      result: finish({ status: "unavailable", terminal: WEB_SEARCH_LIMIT, speak: WEB_SEARCH_LIMIT, tool: null }, pushTurn(session, text, null), "aberta"),
    };
  }
  const closing = onlyStage(dialogue, "encerrar");
  if (closing) {
    return {
      decisao: "encerrar",
      result: {
        status: "ok",
        terminal: closing.texto,
        speak: closing.texto,
        tool: null,
        conversa: "encerrada",
        dialogo: emptyDialogue(),
      },
    };
  }
  const question = onlyStage(dialogue, "esclarecer");
  if (question) {
    session.esclarecimento = { pergunta: question.texto, hipotese: question.hipotese };
    return {
      decisao: "esclarecer",
      result: finish({ status: "ok", terminal: question.texto, speak: question.texto, tool: null }, pushTurn(session, text, null), "aberta"),
    };
  }
  const reply = onlyStage(dialogue, "responder");
  if (reply) {
    session.esclarecimento = null;
    if (!meaning) {
      session.propostaGeral = null;
    }
    return {
      decisao: "resposta",
      result: finish({ status: "ok", terminal: reply.texto, speak: reply.texto, tool: null }, pushTurn(session, text, null), "aberta"),
    };
  }
  if (meaning || isWhyQuestion(normalized)) {
    session.esclarecimento = meaning ? null : session.esclarecimento;
    const speak = meaning
      ? "Entendi essa leitura. Não vou executar nada só com essa confirmação."
      : whySpeech(session);
    return {
      decisao: meaning ? "resposta" : "explicar",
      result: finish({ status: "ok", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta"),
    };
  }
  if (confirmsMeaning(normalized) && session.propostaGeral) {
    const question = `Você confirma executar: ${session.propostaGeral}?`;
    return {
      decisao: "esclarecer",
      result: finish({ status: "ok", terminal: question, speak: question, tool: null }, pushTurn(session, text, null), "aberta"),
    };
  }
  return executePlan(input, session, text, normalized, dialogue.etapas);
}

async function executePlan(
  input: Parameters<typeof executeDialogueTurn>[0],
  session: VoiceDialogue,
  text: string,
  normalized: string,
  etapas: DialogueStage[],
): Promise<DialogueOutcomePlan> {
  const catalog = input.catalogo ?? defaultContextCatalog();
  const reads = etapas.filter((etapa): etapa is Extract<DialogueStage, { tipo: "recuperar" }> => etapa.tipo === "recuperar");
  const tools = etapas.filter((etapa): etapa is Extract<DialogueStage, { tipo: "ferramenta" }> => etapa.tipo === "ferramenta");
  if (tools.some(etapa => etapa.acao === "weather") && etapas.length !== 1) {
    throw new DialogueContractError();
  }
  const cited = contextsCited(normalized, catalog);
  if (reads.some((etapa) => etapa.contextos.length === 0) && cited.length > 1) {
    const speak = `Qual contexto devo usar: ${cited.join(" ou ")}?`;
    session.esclarecimento = { pergunta: speak, hipotese: null };
    return {
      decisao: "esclarecer",
      result: finish({ status: "ok", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta"),
    };
  }
  const agenda = tools.find(tool => tool.acao === "agenda");
  if (agenda) {
    const mentioned = ["imex", "aluai", "pessoal"].filter(name => normalized.split(" ").includes(name));
    const previous = session.consulta?.acao === "agenda" ? session.consulta : null;
    const expected = mentioned[0] ?? previous?.contexto ?? input.domain;
    if (etapas.length !== 1 || mentioned.length > 1 || (agenda.contexto && agenda.contexto !== expected)) {
      const speak = "Qual agenda você quer consultar?";
      return { decisao: "esclarecer", result: finish({ status: "ambiguous", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta") };
    }
    agenda.contexto = expected;
    if (!agenda.valor && previous) agenda.valor = previous.valor;
  }
  if (tools.some(tool => tool.acao !== "agenda") && cited.some(name => isDomain(name) && name !== input.domain) && !reads.length) {
    const speak = "Não tenho autorização para consultar esse domínio nesta chamada.";
    return { decisao: "indisponivel", result: finish({ status: "denied", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta") };
  }
  if (tools.length === 1 && tools[0]?.acao === "pending" && !reads.length && (!tools[0].contexto || tools[0].contexto === input.domain) && !cited.some(name => isDomain(name) && name !== input.domain)) {
    const entities = workItemEntities(text);
    if (!entities.ambiguous && entities.ids.length === 1) {
      const us = entities.ids[0]!;
      const response = pendingOfWorkItem(input.context, input.domain, us);
      return { decisao: "pedido", result: finish(response, pushTurn({ ...session, assunto: "pendencias", us }, text, null), "aberta") };
    }
  }
  const access = readContexts(
    catalog,
    reads.flatMap((etapa) => etapa.contextos),
    reads.map((etapa) => etapa.consulta).filter(Boolean).join(" "),
    input.domain,
  );
  if (access.desconhecidos.length > 0 && access.lidos.length === 0 && tools.length === 0) {
    const speak = "Esse contexto não está cadastrado.";
    return {
      decisao: "indisponivel",
      result: finish({ status: "unavailable", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta"),
    };
  }
  const falasFerramenta: string[] = [];
  let toolStatus: VoiceRequestResult["status"] = "ok";
  let toolName: string | null = null;
  let bloqueio: string | null = null;
  let agendaDiag: VoiceRequestResult["agenda"] | undefined;
  for (const etapa of tools) {
    const target = etapa.contexto ?? input.domain;
    if (!isDomain(target)) { bloqueio = "Esse contexto não está cadastrado."; continue; }
    const allowed = etapa.acao === "agenda" ? (input.agendaDomains ?? [input.domain]).includes(target) : target === input.domain;
    // Context selection never grants access. Only the caller's trusted configuration can.
    if (!allowed) {
      session.consulta = { acao: etapa.acao, valor: etapa.valor, contexto: target };
      bloqueio = "Não tenho acesso autorizado a esse contexto nesta chamada.";
      continue;
    }
    const spec = toolSpec(etapa.acao);
    if (!spec) {
      bloqueio = "Essa capacidade não existe.";
      continue;
    }
    if (spec.confirmacao === "deny" || !toolAllowed(catalog, etapa.acao, input.domain)) {
      bloqueio = spec.confirmacao === "deny" ? WEB_SEARCH_LIMIT : "Essa capacidade não está disponível nesta sessão.";
      continue;
    }
    if (etapa.acao === "weather") {
      // A weather turn executes only this read; no private history is sent to the API.
      return { decisao: "clima", result: await weatherTurn(input, session, text, etapa.valor) };
    }
    const canonical = canonicalRequest(etapa.acao, etapa.valor);
    if (canonical.kind === "absent") {
      bloqueio = "Essa capacidade não existe.";
      continue;
    }
    if (canonical.kind === "missing") {
      session.propostaGeral = null;
      session.esclarecimento = { pergunta: canonical.speak, hipotese: null };
      return {
        decisao: "esclarecer",
        result: finish({ status: "ok", terminal: canonical.speak, speak: canonical.speak, tool: null }, pushTurn(session, text, null), "aberta"),
      };
    }
    const phrase = canonical.kind === "original" ? text : canonical.text;
    if (spec.confirmacao === "ask") {
      session.esclarecimento = null;
      session.propostaGeral = phrase;
      const question = `Você quer que eu execute: ${phrase}?`;
      return {
        decisao: "autorizar",
        result: finish({ status: "ok", terminal: question, speak: question, tool: null }, pushTurn(session, text, null), "aberta"),
      };
    }
    const result = await answerSpokenRequest({
      context: input.context,
      domain: target,
      text: phrase,
      google: input.google,
      provider: null,
      ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
      ...(input.yogurt ? { yogurt: input.yogurt } : {}),
      ...(input.yogurtReader ? { yogurtReader: input.yogurtReader } : {}),
    });
    if (etapa.acao === "yogurt" && result.speak === VOICE_COMMAND_UNAVAILABLE_SPEECH && result.tool === null) {
      const speak = "Qual reunião do Yogurt você quer consultar?";
      session.esclarecimento = { pergunta: speak, hipotese: null };
      return { decisao: "esclarecer", result: finish({ status: "ok", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta") };
    }
    const fala = result.speak ?? result.terminal;
    if (fala) {
      falasFerramenta.push(fala);
    }
    toolStatus = result.status;
    toolName = result.tool;
    if (result.agenda) {
      agendaDiag = result.agenda;
    }
    session.consulta = { acao: etapa.acao, valor: etapa.valor, contexto: target };
  }
  const partes = [
    ...access.lidos.map((item) => item.texto),
    ...falasFerramenta,
  ];
  if (partes.length > 0 && bloqueio === WEB_SEARCH_LIMIT) {
    partes.push(WEB_SEARCH_LIMIT);
  }
  if (partes.length === 0 && bloqueio) {
    return {
      decisao: bloqueio === WEB_SEARCH_LIMIT ? "limitacao" : "indisponivel",
      result: finish({ status: "unavailable", terminal: bloqueio, speak: bloqueio, tool: null }, pushTurn(session, text, null), "aberta"),
    };
  }
  if (access.indisponiveis.length > 0 && partes.length === 0) {
    const speak = "Esse contexto não está disponível nesta sessão.";
    return {
      decisao: "contexto",
      result: finish({ status: "unavailable", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta"),
    };
  }
  if (access.semMemoria.length > 0 && partes.length === 0) {
    const speak = "Esse contexto não tem memória disponível.";
    return {
      decisao: "contexto",
      result: finish({ status: "ok", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta"),
    };
  }
  if (partes.length === 0) {
    throw new DialogueContractError();
  }
  session.propostaGeral = null;
  session.esclarecimento = null;
  const speak = partes.join(" ");
  const state = pushTurn(session, text, null);
  if (toolName) {
    state.assunto = toolName;
  }
  const failed = toolStatus === "unavailable" || toolStatus === "denied";
  return {
    decisao: access.lidos.length > 0 && !toolName ? "contexto" : failed ? "falha" : "pedido",
    ...(agendaDiag ? { agenda: { consultou: agendaDiag.consultou, resultado: agendaDiag.resultado, quantidade: agendaDiag.quantidade }, etapa: "ferramenta", origem: "modelo" as const } : {}),
    result: finish({
      status: failed ? "unavailable" : "ok",
      terminal: speak,
      speak,
      tool: toolName,
      ...(agendaDiag ? { agenda: agendaDiag } : {}),
    }, state, "aberta", agenda ? "Consulta de agenda apresentada." : undefined),
  };
}


function agendaHint(interpretation: ConversationInterpretation): AgendaToolHint | null {
  for (const etapa of interpretation.etapas) {
    if (etapa.tipo !== "ferramenta" || etapa.acao !== "agenda") {
      continue;
    }
    const fromValue = agendaHintFromToolValue(etapa.parametros ?? etapa.valor);
    const fromContext = etapa.contexto && isDomain(etapa.contexto) ? etapa.contexto : null;
    if (!fromValue && !fromContext) {
      return null;
    }
    return {
      dataTexto: fromValue?.dataTexto ?? null,
      dominio: fromValue?.dominio ?? fromContext,
    };
  }
  return null;
}

function isOtherCapability(norm: string): boolean {
  if (mentionsReview(norm) || asksWeather(norm) || /\bpendenc/.test(norm) || /\b(checkpoint|onde paramos|paramos)\b/.test(norm) || /\bresumo\b/.test(norm)) {
    return true;
  }
  if (/^(que horas|que hora|qual a hora|qual e a hora|me diz as horas|me diz a hora)\b/.test(norm)) {
    return true;
  }
  return /\bcomo esta\b/.test(norm) && /\bdia\b/.test(norm);
}


export function catalogSpeech(domain: Domain, catalog: ContextCatalog = defaultContextCatalog()): string {
  const extras = [
    ...new Set(
      catalog.contextos
        .filter((item) => item.dominios.includes(domain))
        .flatMap((item) => item.capacidades)
        .flatMap((id) => {
          const spec = toolSpec(id);
          return spec?.confirmacao === "ask" ? [spec.descricao] : [];
        }),
    ),
  ];
  const extra = extras.length > 0 ? ` Também posso ${extras.join(" e ")}, com a confirmação dessa capacidade.` : "";
  return `Converso sobre assuntos gerais quando o modelo está disponível. Os contextos especializados ficam no catálogo e não limitam os assuntos. Também consulto a previsão do tempo para uma cidade informada. Sem o modelo, digo as horas, leio a agenda, listo pendências, digo onde paramos, resumo um dia com data, crio ou altero lembrete local e consulto o Yogurt se estiver habilitado.${extra} Não tenho pesquisa na internet e não invento notícia nem data de lançamento. Não anoto nem envio mensagens.`;
}

function degradationSpeech(categoria: string | null): string {
  if (categoria === "configuracao_invalida" || categoria === "modelo_indisponivel" || !categoria) {
    return "Não estou conseguindo conversar agora. Preciso de um ajuste para voltar a responder.";
  }
  if (categoria === "contrato_invalido") return "Não consegui formular a resposta agora. Podemos tentar de novo?";
  return "Não consegui responder agora. Podemos tentar de novo?";
}

function confirmsMeaning(norm: string): boolean {
  return /^(exatamente|correto|certinho|isso mesmo|era isso|foi isso|e isso|sim|isso)$/.test(norm);
}

function isWhyQuestion(norm: string): boolean {
  return /^(e )?por ?que\b/.test(norm);
}

function whySpeech(session: VoiceDialogue): string {
  const resumo = session.ultimoResultado?.resumo?.trim();
  if (!resumo) {
    return "Não vou repetir uma ação. Não há resultado anterior nesta sessão.";
  }
  return `Não vou repetir a última ação. O resultado foi: ${resumo.slice(0, 240)}`;
}

function isCapabilityQuestion(norm: string): boolean {
  norm = norm.replace(/^o que que\b/, "o que");
  return /^(o que voce (pode|sabe) fazer|o que voce (faz|consegue fazer|consegue resolver|resolve)|quais sao suas capacidades|me diz o que voce pode fazer|me fala o que voce pode fazer)$/.test(norm);
}

type Canon =
  | { kind: "text"; text: string }
  | { kind: "original" }
  | { kind: "missing"; speak: string }
  | { kind: "absent" };

function canonicalRequest(action: string, value: string): Canon {
  const clean = value.trim();
  if (action === "clock" && (clean === "" || normalizeUtterance(clean) === "agora")) {
    return { kind: "text", text: "que horas são" };
  }
  if (action === "agenda") {
    const day = normalizeUtterance(clean);
    if (day === "hoje" || day === "amanha") {
      return { kind: "text", text: `quais são minhas reuniões ${day === "amanha" ? "amanhã" : "hoje"}` };
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      return { kind: "text", text: `quais são minhas reuniões ${clean}` };
    }
    return { kind: "missing", speak: AGENDA_DATE_SPEECH };
  }
  if ((action === "pending" || action === "checkpoint") && !/[\r\n]/.test(clean) && clean.length <= 80) {
    const base = action === "pending" ? "quais são minhas pendências" : "onde paramos";
    return { kind: "text", text: clean ? `${base} no projeto ${clean}` : `${base}?` };
  }
  if (action === "summary") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      return { kind: "text", text: `resumo ${clean}` };
    }
    return { kind: "missing", speak: "Informe a data do resumo no formato AAAA-MM-DD." };
  }
  if (action === "day" && clean === "") {
    return { kind: "text", text: "como está meu dia?" };
  }
  if (action === "review") {
    if (/^[1-9]\d{2,8}$/.test(clean)) {
      return { kind: "text", text: `revisar a US ${clean}` };
    }
    return { kind: "missing", speak: "Qual é a US?" };
  }
  if (action === "reminder") {
    const direct = parseLocalReminder(clean);
    const prefixed = direct ? clean : parseLocalReminder(`Me lembra de ${clean}`);
    if (direct) {
      return { kind: "text", text: clean };
    }
    if (prefixed) {
      return { kind: "text", text: `Me lembra de ${clean}` };
    }
    return { kind: "missing", speak: REMINDER_INCOMPLETE_SPEECH };
  }
  if (action === "yogurt" && clean === "") {
    return { kind: "original" };
  }
  return { kind: "absent" };
}

/** Only city and day cross the weather boundary. Never send transcript/history. */
async function weatherTurn(
  input: Parameters<typeof executeDialogueTurn>[0], session: VoiceDialogue, text: string, city?: string,
): Promise<SpokenTurn> {
  const explicit = /\bem\s+([\p{L} ,.-]{2,80}?)[?!.]*$/iu.exec(text)?.[1]?.trim().replace(/\s+(hoje|amanh[ãa])$/iu, "");
  const bareCity = session.aguardandoCidade ? text.trim() : null;
  const remembered = session.clima && weatherIsFresh(session.clima, input.context.now()) ? session.clima.cidadeConsulta : null;
  const cidade = explicit ?? bareCity ?? (city?.trim() || null) ?? remembered ?? input.cidadeClima ?? null;
  const day = /\bamanha\b/.test(normalizeUtterance(text)) ? 1 : session.aguardandoCidade ? session.diaClimaPendente ?? 0 : 0;
  session.diaClimaPendente = day;
  const response = await answerWeather({ cidade, day, now: input.context.now(), fetchImpl: input.fetchImpl ?? fetch });
  session.aguardandoCidade = response.needsCity;
  session.clima = response.snapshot;
  session.delegacaoPendente = null;
  session.delegacaoAssunto = null;
  session.consulta = null;
  session.propostaGeral = null;
  session.proposta = null;
  session.esclarecimento = null;
  const state = pushTurn(session, text, null);
  state.assunto = "clima";
  return finish(response.result, state, "aberta");
}

/** Checks the very same dialogue prompt/parser without executing any proposed capability. */
export async function checkDialogueProvider(provider: LlmProvider): Promise<{ pronto: boolean; categoria: string | null }> {
  try {
    const interpretation = await interpretConversation(provider, "pessoal", emptyDialogue(), "O que que você faz?", defaultContextCatalog(), new Date(), "America/Sao_Paulo");
    return interpretation.etapas.length === 1 && ["responder", "esclarecer", "capacidades"].includes(interpretation.etapas[0]!.tipo)
      ? { pronto: true, categoria: null } : { pronto: false, categoria: "contrato_invalido" };
  } catch (error) {
    return { pronto: false, categoria: error instanceof DialogueContractError ? "contrato_invalido" : error instanceof LlmProviderError ? (error.httpStatus ? `${error.category}_${error.httpStatus}` : error.category) : "falha_inferencia" };
  }
}
