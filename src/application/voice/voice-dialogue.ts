/** Contexto temporário de uma sessão de voz. Não é a memória persistente. */

import fs from "node:fs";
import { completenessIntent } from "../../domain/completeness.js";
import type { Domain } from "../../domain/constants.js";
import type { GoogleConfig, YogurtConfig } from "../../infrastructure/config.js";
import type { YogurtCall } from "../../infrastructure/yogurt/client.js";
import { LlmProviderError } from "../../domain/llm.js";
import type { LlmProvider } from "../../domain/llm.js";
import { beginTurn, recordAgent, recordDialogue, telemetryActive } from "../../domain/observability.js";
import { reviewWorkItemId, type ReviewReport } from "../../domain/review.js";
import {
  extractWorkItemIds,
  hasUnknownToken,
  isAmbiguousUtterance,
  isConfirmUtterance,
  isExplicitReviewRequest,
  isRefusalUtterance,
  looksLikeReviewToken,
  mayNeedInterpretation,
  mentionsReview,
  normalizeUtterance,
  pointsAtContext,
  stripWake,
} from "../../domain/speech-text.js";
import { delegateReview, type ReviewExecutor, type ReviewProbe } from "../actions/review-delegation.js";
import { answerSpokenRequest } from "../agenda/day-routine.js";
import { listPending, type WorkLogContext } from "../memory/work-log.js";
import {
  ambiguousProposalQuestion,
  judgeUnclearSpeech,
  reviewConfirmationQuestion,
  type ReviewProposal,
} from "../conversation/utterance-interpretation.js";
import { REMINDER_INCOMPLETE_SPEECH, parseLocalReminder } from "../reminders/index.js";
import {
  AGENDA_DATE_SPEECH,
  AGENDA_FAILURE_SPEECH,
  AGENDA_UNQUERIED_SPEECH,
  agendaHintFromToolValue,
  answerAgendaQuestion,
  parseAgendaPending,
  planAgendaTurn,
  statesScheduleFact,
  type AgendaPending,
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

import { asksCurrentPublicFact, claimsFreshFact, conversationPrompt, interpretationPayload } from "../conversation/dialogue-context.js";
import { asksWeather, answerWeather, weatherIsFresh, parseWeatherSnapshot, type WeatherSnapshot } from "../agenda/weather-dialogue.js";

export { normalizeUtterance };

export const SESSION_FAREWELL = "Até depois.";

export interface DialogueTurn {
  papel: "usuario" | "moah";
  texto: string;
}

export interface MeaningClarification {
  pergunta: string;
  hipotese: string | null;
}

export interface DialogueOutcome {
  ferramenta: string | null;
  status: string;
  resumo: string;
}

export interface VoiceDialogue {
  turns: DialogueTurn[];
  assunto: string | null;
  us: string | null;
  projeto: string | null;
  pergunta: "us" | null;
  proposta: ReviewProposal | null;
  propostaGeral?: string | null;
  esclarecimento: MeaningClarification | null;
  ultimoResultado: DialogueOutcome | null;
  clima?: WeatherSnapshot | null;
  aguardandoCidade?: boolean;
  diaClimaPendente?: 0 | 1;
  falhaModelo?: string | null;
  agendaPendente?: AgendaPending | null;
  acoes: string[];
}

export type DialogueDecision =
  | { kind: "end"; speak: string | null; state: VoiceDialogue }
  | { kind: "ask"; speak: string; state: VoiceDialogue }
  | { kind: "review"; us: string; repetir: boolean; state: VoiceDialogue }
  | { kind: "pending-us"; us: string; state: VoiceDialogue }
  | { kind: "forward"; text: string; state: VoiceDialogue };

export function emptyDialogue(): VoiceDialogue {
  return {
    turns: [],
    assunto: null,
    us: null,
    projeto: null,
    pergunta: null,
    proposta: null,
    esclarecimento: null,
    ultimoResultado: null,
    acoes: [],
  };
}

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
  fs.writeFileSync(file, `${JSON.stringify(state)}\n`, "utf8");
}

export function interpretUtterance(
  state: VoiceDialogue,
  text: string,
  scope?: { context: WorkLogContext; domain: Domain },
): DialogueDecision {
  const current = cloneDialogue(state);
  const original = text.trim();
  const norm = stripWake(normalizeUtterance(original));
  if (!norm) {
    return { kind: "forward", text: original, state: current };
  }
  if (norm === "moah pare") {
    return { kind: "end", speak: null, state: emptyDialogue() };
  }
  if (isClosingUtterance(norm)) {
    return { kind: "end", speak: SESSION_FAREWELL, state: emptyDialogue() };
  }
  if (current.proposta) {
    const pending = resolveProposal(current, original, norm, scope);
    if (pending) {
      return pending;
    }
  }
  if (current.pergunta === "us" && isPendingRefusal(norm)) {
    return { kind: "end", speak: SESSION_FAREWELL, state: emptyDialogue() };
  }
  const continued = continuedRequest(norm);
  const active = continued ?? norm;
  const remembered = remember(current, active);
  if (wantsPending(active) && pointsAtContext(active) && remembered.us) {
    remembered.assunto = "pendencias";
    remembered.pergunta = null;
    return { kind: "pending-us", us: remembered.us, state: pushTurn(remembered, original, null) };
  }
  if (isOtherWorkItem(active) && wantsReview(active)) {
    remembered.us = null;
    remembered.assunto = "review";
    remembered.pergunta = "us";
    remembered.proposta = null;
    return {
      kind: "ask",
      speak: "Qual é a US?",
      state: pushTurn(remembered, original, "Qual é a US?"),
    };
  }
  if (remembered.pergunta === "us" && !wantsReview(active) && !wantsPending(active)) {
    const only = onlyWorkItem(active);
    if (only) {
      remembered.us = only;
      remembered.pergunta = null;
      remembered.assunto = "review";
      remembered.proposta = null;
      return { kind: "review", us: only, repetir: asksRepeat(active), state: pushTurn(remembered, original, null) };
    }
  }
  if (wantsReview(active)) {
    const ids = extractWorkItemIds(active);
    if (ids.length > 1) {
      const speak = "Não entendi qual US.";
      remembered.assunto = "review";
      remembered.pergunta = "us";
      remembered.proposta = null;
      return { kind: "ask", speak, state: pushTurn(remembered, original, speak) };
    }
    const us = ids[0] ?? (isOtherWorkItem(active) ? null : remembered.us);
    if (!us) {
      remembered.assunto = "review";
      remembered.pergunta = "us";
      remembered.us = null;
      remembered.proposta = null;
      return {
        kind: "ask",
        speak: "Qual é a US?",
        state: pushTurn(remembered, original, "Qual é a US?"),
      };
    }
    remembered.us = us;
    remembered.assunto = "review";
    remembered.pergunta = null;
    remembered.proposta = null;
    const key = `review:${us}`;
    if (remembered.acoes.includes(key) && !asksRepeat(active)) {
      const speak = `O review da US ${us} já foi encaminhado nesta conversa.`;
      return { kind: "ask", speak, state: pushTurn(remembered, original, speak) };
    }
    return {
      kind: "review",
      us,
      repetir: asksRepeat(active),
      state: pushTurn(remembered, original, null),
    };
  }
  remembered.pergunta = null;
  return { kind: "forward", text: continued ? restoreRequest(original) : original, state: pushTurn(remembered, original, null) };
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
  };
  let text = input.text;
  let session = cloneDialogue(input.state);
  try {
    const normalized = stripWake(normalizeUtterance(text));
    const completeness = completenessIntent(text, session);
    if (completeness) {
      trace.decisao = "completude";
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
        return finish({ status: "ambiguous", terminal: question, speak: question, tool: null }, withAssistant(session, question), "aberta");
      }
      return await runReview(input, completeness.us, true, session, "completude");
    }
    if (isClosingUtterance(normalized)) {
      trace.decisao = "encerrar";
      trace.etapa = "deterministico";
      trace.categoria = null;
      return { status: "ok", terminal: SESSION_FAREWELL, speak: SESSION_FAREWELL, tool: null, conversa: "encerrada", dialogo: emptyDialogue() };
    }

    if (asksWeather(normalized) || (session.aguardandoCidade && !isClosingUtterance(normalized) && /^[\p{L} ,.-]{2,80}$/u.test(text.trim()) && !/\b(obrigad[oa]|valeu|explica|quero|nao|deixa|esquece|horas|revisar|api|amanha)\b/.test(normalized))) {
      trace.decisao = "clima";
      trace.etapa = "ferramenta";
      trace.categoria = null;
      const result = await weatherTurn(input, session, text);
      trace.categoria = result.status === "unavailable" ? "clima_indisponivel" : null;
      return result;
    }
    session.aguardandoCidade = false;
    if (isInstantClockRequest(normalized)) {
      // Exact, local clock requests do not need model interpretation. Treat
      // them as a topic change and discard pending conversational proposals.
      session.propostaGeral = null;
      session.esclarecimento = null;
      session.assunto = null;
      trace.decisao = "relogio";
      trace.etapa = "deterministico";
      trace.categoria = null;
      const deterministic = await runDeterministic(input, session, text, null);
      trace.decisao = deterministic.decisao;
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
    const meaningOpen = Boolean(session.esclarecimento);
    const authorizesTool = /^(pode fazer|confirmo)$/.test(normalized) || (/^(sim|isso)$/.test(normalized) && !meaningOpen);
    if (session.propostaGeral && authorizesTool) {
      text = session.propostaGeral;
      session.propostaGeral = null;
      session.esclarecimento = null;
    } else if (input.provider && !isClosingUtterance(normalized) && !mentionsReview(normalized) && !session.proposta) {
      try {
        const interpretation = await interpretConversation(input.provider, input.domain, session, text, input.catalogo ?? defaultContextCatalog(), input.context.now(), input.context.timeZone);
        session.falhaModelo = null;
        trace.modelo = interpretation.modelo ?? trace.modelo;
        const applied = await applyConversation(input, session, text, normalized, interpretation);
        trace.origem = applied.origem ?? "modelo";
        trace.decisao = applied.decisao;
        trace.etapa = applied.etapa ?? "inferencia";
        trace.categoria = null;
        if (applied.agenda) {
          trace.consultaAgenda = applied.agenda.consultou ? "sim" : "nao";
          trace.resultadoAgenda = applied.agenda.resultado;
          trace.quantidade = applied.agenda.quantidade;
        }
        return applied.result;
      } catch (error) {
        const contrato = error instanceof DialogueContractError;
        trace.origem = "deterministico";
        trace.categoria = contrato ? "contrato_invalido" : error instanceof LlmProviderError ? (error.httpStatus ? `${error.category}_${error.httpStatus}` : error.category) : "falha_inferencia";
        trace.codigoTransporte = error instanceof LlmProviderError ? error.transportCode ?? null : null;
        trace.etapa = contrato ? "contrato" : "inferencia";
        session.propostaGeral = null;
      }
    }
    const deterministic = await runDeterministic(input, session, text, trace.categoria);
    trace.decisao = deterministic.decisao;
    trace.etapa = deterministic.etapa ?? trace.etapa;
    if (deterministic.agenda) {
      trace.consultaAgenda = deterministic.agenda.consultou ? "sim" : "nao";
      trace.resultadoAgenda = deterministic.agenda.resultado;
      trace.quantidade = deterministic.agenda.quantidade;
    }
    return deterministic.result;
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
        modelo: trace.modelo,
        duracaoMs: Date.now() - started,
        etapa: trace.etapa,
        categoria: trace.categoria,
        consultaAgenda: trace.consultaAgenda,
        resultadoAgenda: trace.resultadoAgenda,
        ...(trace.codigoTransporte ? { codigoTransporte: trace.codigoTransporte } : {}),
      };
      if (trace.quantidade !== null) {
        linha.quantidade = trace.quantidade;
      }
      process.stderr.write(`${JSON.stringify(linha)}\n`);
    }
  }
}

export function outboundText(decision: DialogueDecision): string | null {
  if (decision.kind === "forward") {
    return decision.text;
  }
  if (decision.kind === "review") {
    return `revisar a US ${decision.us}`;
  }
  if (decision.kind === "pending-us") {
    return `quais são as pendências da US ${decision.us}`;
  }
  return null;
}

function runReview(
  input: {
    context: WorkLogContext;
    domain: Domain;
    review?: { probe: ReviewProbe; executor: ReviewExecutor } | null;
  },
  usText: string,
  repetir: boolean,
  state: VoiceDialogue,
  objetivo?: "completude",
): Promise<VoiceRequestResult & { conversa: "aberta" | "encerrada"; dialogo: VoiceDialogue }> {
  const key = `${objetivo ?? "review"}:${usText}`;
  if (state.acoes.includes(key) && !repetir) {
    recordAgent({ status: "duplicate", durationMs: 0, executionId: null, attempts: 0, sent: false });
    const speak = `O review da US ${usText} já foi encaminhado nesta conversa.`;
    return Promise.resolve({
      status: "ok",
      terminal: speak,
      speak,
      tool: "review_us",
      conversa: "aberta",
      dialogo: withAssistant(state, speak),
    });
  }
  let us: number;
  try {
    us = reviewWorkItemId(usText);
  } catch {
    const speak = "Não entendi o número da US.";
    return Promise.resolve({
      status: "unavailable",
      terminal: speak,
      speak,
      tool: null,
      conversa: "aberta",
      dialogo: withAssistant({ ...state, pergunta: "us" }, speak),
    });
  }
  if (!input.review) {
    const speak = "O review não foi enviado. O executor não está disponível nesta chamada.";
    return Promise.resolve({
      status: "unavailable",
      terminal: speak,
      speak,
      tool: null,
      conversa: "aberta",
      dialogo: withAssistant(state, speak),
    });
  }
  return delegateReview({
    us,
    ...(objetivo ? { objetivo } : {}),
    execucao: null,
    signal: new AbortController().signal,
    probe: input.review.probe,
    executor: input.review.executor,
  })
    .then((report) => {
      const speak = objetivo === "completude"
        ? report.status === "concluido"
          ? `Análise de completude da US ${report.us}: ${report.resumo}`
          : report.erro ?? "Não consegui verificar a completude desta US."
        : speakReview(report);
      const next = withAssistant(state, speak);
      next.acoes = [...next.acoes, key];
      return {
        status: report.status === "concluido" ? ("ok" as const) : ("unavailable" as const),
        terminal: objetivo === "completude" ? [speak, ...report.evidencias].join("\n") : speak,
        speak,
        tool: objetivo === "completude" ? "analisar_completude_us" : "review_us",
        conversa: "aberta" as const,
        dialogo: next,
      };
    })
    .catch((error: unknown) => {
      const speak = error instanceof Error && error.message.trim() ? error.message.trim() : "Não consegui encaminhar o review.";
      return {
        status: "unavailable" as const,
        terminal: speak,
        speak,
        tool: "review_us",
        conversa: "aberta" as const,
        dialogo: withAssistant(state, speak),
      };
    });
}

function pendingOfWorkItem(context: WorkLogContext, domain: Domain, us: string): VoiceRequestResult {
  const actions = listPending(context, { domain, project: null, status: "pendente" });
  const matched = actions.filter((item) => `${item.action.description} ${item.project ?? ""}`.includes(us));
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

function speakReview(report: ReviewReport): string {
  if (report.status === "concluido") {
    const resumo = report.resumo.trim();
    const curto = resumo.length > 240 ? `${resumo.slice(0, 237)}...` : resumo;
    return curto ? `Review da US ${report.us} concluído. ${curto}` : `Review da US ${report.us} concluído.`;
  }
  if (report.erro?.trim()) {
    return report.erro.trim();
  }
  return `Review da US ${report.us} ficou ${report.status}.`;
}

function finish(
  result: VoiceRequestResult,
  state: VoiceDialogue,
  conversa: "aberta" | "encerrada",
): VoiceRequestResult & { conversa: "aberta" | "encerrada"; dialogo: VoiceDialogue } {
  if (conversa === "encerrada") return { ...result, conversa, dialogo: emptyDialogue() };
  const spoken = result.speak ?? result.terminal;
  const dialogo = spoken ? withAssistant(state, spoken) : cloneDialogue(state);
  dialogo.ultimoResultado = {
    ferramenta: result.tool,
    status: result.status,
    resumo: spoken.slice(0, 400),
  };
  return { ...result, conversa, dialogo };
}

function withAssistant(state: VoiceDialogue, texto: string): VoiceDialogue {
  const next = cloneDialogue(state);
  const turns: DialogueTurn[] = [...next.turns, { papel: "moah", texto }];
  next.turns = turns.slice(-12);
  return next;
}

function pushTurn(state: VoiceDialogue, usuario: string, moah: string | null): VoiceDialogue {
  const turns: DialogueTurn[] = [...state.turns, { papel: "usuario", texto: usuario }];
  if (moah) {
    turns.push({ papel: "moah", texto: moah });
  }
  return { ...state, turns: turns.slice(-12) };
}

function remember(state: VoiceDialogue, norm: string): VoiceDialogue {
  const next = cloneDialogue(state);
  const ids = extractWorkItemIds(norm);
  const us = ids.length === 1 ? ids[0] : null;
  if (us && /\bus/.test(norm)) {
    next.us = us;
  }
  return next;
}

function resolveProposal(
  state: VoiceDialogue,
  original: string,
  norm: string,
  scope?: { context: WorkLogContext; domain: Domain },
): DialogueDecision | null {
  const proposta = state.proposta;
  if (!proposta) {
    return null;
  }
  if (scope && isTopicChange(resolveVoiceIntent(scope.context, scope.domain, original))) {
    state.proposta = null;
    return null;
  }
  if (isExplicitReviewRequest(norm)) {
    state.proposta = null;
    return null;
  }
  if (isConfirmUtterance(norm) || (isConfirmPrefix(norm) && sameWorkItem(norm, proposta.us))) {
    return acceptProposal(state, original, proposta.us, norm);
  }
  if (isRefusalUtterance(norm)) {
    const speak = "Tudo bem.";
    const next = { ...state, proposta: null, pergunta: null };
    return { kind: "ask", speak, state: pushTurn(next, original, speak) };
  }
  if (/\boutra us\b/.test(norm) && extractWorkItemIds(norm).length === 0) {
    const speak = "Qual é a US?";
    const next = { ...state, proposta: null, us: null, assunto: "review", pergunta: "us" as const };
    return { kind: "ask", speak, state: pushTurn(next, original, speak) };
  }
  const corrected = cleanCorrection(norm, proposta.us);
  if (corrected) {
    return acceptProposal(state, original, corrected, norm);
  }
  const ids = extractWorkItemIds(norm);
  const reviewish = mentionsReview(norm) || norm.split(" ").some((token) => looksLikeReviewToken(token));
  const outraFalaIncerta =
    !isAmbiguousUtterance(norm) && reviewish && hasUnknownToken(norm) && ids.length === 1 && ids[0] !== proposta.us;
  if (outraFalaIncerta) {
    state.proposta = null;
    return null;
  }
  const speak = ambiguousProposalQuestion(proposta.us);
  return { kind: "ask", speak, state: pushTurn(state, original, speak) };
}

function acceptProposal(state: VoiceDialogue, original: string, us: string, norm: string): DialogueDecision {
  const next = { ...state, proposta: null, pergunta: null, us, assunto: "review" };
  return { kind: "review", us, repetir: asksRepeat(norm), state: pushTurn(next, original, null) };
}

function isTopicChange(intent: ReturnType<typeof resolveVoiceIntent>): boolean {
  if (intent.kind === "none") {
    return false;
  }
  if (intent.kind === "unavailable") {
    return intent.speak !== VOICE_COMMAND_UNAVAILABLE_SPEECH;
  }
  return true;
}

function isConfirmPrefix(norm: string): boolean {
  return /^(sim|isso|pode fazer|pode|quero|confirma|confirmo)\b/.test(norm);
}

function sameWorkItem(norm: string, us: string): boolean {
  const ids = extractWorkItemIds(norm);
  return ids.length === 0 || (ids.length === 1 && ids[0] === us);
}

function cleanCorrection(norm: string, current: string): string | null {
  const ids = extractWorkItemIds(norm);
  if (ids.length !== 1 || ids[0] === current) {
    return null;
  }
  const id = ids[0] ?? "";
  const bare = /^(?:a |e |e a |us |a us |numero )?[1-9]\d{2,8}$/.test(norm);
  const cue =
    /\b(nao|numero|us|corrige|corrigir|troca|trocar|na verdade|quis dizer|queria|era)\b/.test(norm) ||
    /^(sim|isso|pode fazer|pode|quero|confirma|confirmo)\b/.test(norm);
  if (!bare && !cue) {
    return null;
  }
  const tokens = norm.split(" ").filter((token) => token !== id && token !== `us${id}`);
  const allowed =
    /^(nao|e|a|o|us|numero|corrige|corrigir|troca|trocar|na|verdade|quis|dizer|queria|era|essa|esse|sim|isso|pode|fazer|quero|confirma|confirmo)$/;
  if (!bare && tokens.some((token) => !allowed.test(token))) {
    return null;
  }
  return id;
}

async function clarifyUnclear(
  domain: Domain,
  text: string,
  state: VoiceDialogue,
  provider: LlmProvider | null,
): Promise<DialogueDecision> {
  const judged = await judgeUnclearSpeech({ provider, domain, text, state });
  if (judged.action === "propose") {
    const speak = reviewConfirmationQuestion(judged.us);
    const next = {
      ...state,
      assunto: "review",
      us: judged.us,
      pergunta: null,
      proposta: { intencao: "review_us" as const, us: judged.us },
    };
    return { kind: "ask", speak, state: withAssistant(next, speak) };
  }
  const next = { ...state, proposta: null, pergunta: null };
  return { kind: "ask", speak: judged.speak, state: withAssistant(next, judged.speak) };
}

function cloneDialogue(state: VoiceDialogue): VoiceDialogue {
  return {
    turns: state.turns.map((turn) => ({ ...turn })),
    assunto: state.assunto,
    us: state.us,
    projeto: state.projeto,
    pergunta: state.pergunta,
    proposta: state.proposta ?? null,
    acoes: [...state.acoes],
    propostaGeral: state.propostaGeral ?? null,
    esclarecimento: state.esclarecimento
      ? { pergunta: state.esclarecimento.pergunta, hipotese: state.esclarecimento.hipotese }
      : null,
    ultimoResultado: state.ultimoResultado ? { ...state.ultimoResultado } : null,
    clima: state.clima ? { ...state.clima } : null,
    aguardandoCidade: state.aguardandoCidade ?? false,
    diaClimaPendente: state.diaClimaPendente ?? 0,
    falhaModelo: state.falhaModelo ?? null,
    agendaPendente: state.agendaPendente ? { ...state.agendaPendente } : null,
  };
}

function parseDialogue(value: unknown): VoiceDialogue {
  if (!value || typeof value !== "object") {
    return emptyDialogue();
  }
  const record = value as Record<string, unknown>;
  const turns: DialogueTurn[] = Array.isArray(record.turns)
    ? record.turns.flatMap((turn): DialogueTurn[] => {
        if (!turn || typeof turn !== "object") {
          return [];
        }
        const item = turn as Record<string, unknown>;
        const papel = item.papel === "usuario" || item.papel === "moah" ? item.papel : null;
        if (papel === null || typeof item.texto !== "string") {
          return [];
        }
        return [{ papel, texto: item.texto }];
      })
    : [];
  return {
    turns: turns.slice(-12),
    assunto: typeof record.assunto === "string" ? record.assunto : null,
    us: typeof record.us === "string" ? record.us : null,
    projeto: typeof record.projeto === "string" ? record.projeto : null,
    pergunta: record.pergunta === "us" ? "us" : null,
    proposta: parseProposal(record.proposta),
    propostaGeral: typeof record.propostaGeral === "string" ? record.propostaGeral : null,
    esclarecimento: parseClarification(record.esclarecimento),
    ultimoResultado: parseOutcome(record.ultimoResultado),
    clima: parseWeatherSnapshot(record.clima),
    aguardandoCidade: record.aguardandoCidade === true,
    diaClimaPendente: record.diaClimaPendente === 1 ? 1 : 0,
    falhaModelo: typeof record.falhaModelo === "string" ? record.falhaModelo.slice(0, 80) : null,
    agendaPendente: parseAgendaPending(record.agendaPendente),
    acoes: Array.isArray(record.acoes) ? record.acoes.filter((item): item is string => typeof item === "string") : [],
  };
}

function parseClarification(value: unknown): MeaningClarification | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.pergunta !== "string" || !record.pergunta.trim() || record.pergunta.length > 400) {
    return null;
  }
  const hipotese = typeof record.hipotese === "string" && record.hipotese.trim() ? record.hipotese.slice(0, 240) : null;
  return { pergunta: record.pergunta, hipotese };
}

function parseOutcome(value: unknown): DialogueOutcome | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.status !== "string" || typeof record.resumo !== "string") {
    return null;
  }
  return {
    ferramenta: typeof record.ferramenta === "string" ? record.ferramenta.slice(0, 80) : null,
    status: record.status.slice(0, 40),
    resumo: record.resumo.slice(0, 400),
  };
}

function parseProposal(value: unknown): ReviewProposal | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (record.intencao !== "review_us" || typeof record.us !== "string" || !/^[1-9]\d{2,8}$/.test(record.us)) {
    return null;
  }
  return { intencao: "review_us", us: record.us };
}

function isClosingUtterance(norm: string): boolean {
  if (isQuestionAbout(norm)) return false;
  // Match the whole utterance: courtesy must never swallow a following request.
  const courtesy = "(?:obrigad[oa](?: (?:ia|moah|moa))?(?: (?:pela ajuda|pelo atendimento|pelo tempo))?|muito obrigad[oa](?: pela ajuda)?|valeu(?: (?:pela ajuda|pelo atendimento))?|ate (?:mais|logo|depois)|bom trabalho)";
  const closing = "(?:agora nao|nao (?:preciso|quero)(?: de)? mais(?: nada)?|nao preciso de mais nada|(?:e |era |seria )?so isso|era isso|por (?:hoje|enquanto) e so|pode descansar|(?:pode )?encerrar(?: a conversa)?|encerre a conversa)";
  const polite = new RegExp(`^(?:${courtesy})(?: e ${courtesy}| ${courtesy})*$`);
  if (polite.test(norm)) return true;
  return new RegExp(`^(?:(?:perfeito|otimo|beleza)(?: moah| moa)? )?(?:${courtesy} )?${closing}(?: (?:e )?${courtesy})*$`).test(norm) ||
    /^(?:perfeito|otimo|beleza)(?: moah| moa)? (?:muito )?obrigad[oa]$/.test(norm);
}

function isQuestionAbout(norm: string): boolean {
  return /^(como|o que|qual|quais|quando|por que|porque|pra que|para que)\b/.test(norm);
}

function isPendingRefusal(norm: string): boolean {
  return /^(nao obrigad[oa]|nao valeu|nao era isso)$/.test(norm);
}

function continuedRequest(norm: string): string | null {
  const match = /^(?:obrigad[oa]|valeu|brigado)\s+(?:agora\s+|e\s+|depois\s+)?(.+)$/.exec(norm);
  const rest = match?.[1]?.trim() ?? "";
  if (!rest || isClosingUtterance(rest) || !hasRequest(rest)) {
    return null;
  }
  return rest;
}

function hasRequest(norm: string): boolean {
  return /\b(agora|revis|veja|ver|consulta|lembr|quais|onde|como esta|faz|fazer|quero|precisa|olha|pende|review|us|hora)\b/.test(norm);
}

function restoreRequest(original: string): string {
  const norm = stripWake(normalizeUtterance(original));
  return continuedRequest(norm) ?? original;
}

function wantsReview(norm: string): boolean {
  return isExplicitReviewRequest(norm);
}

function wantsPending(norm: string): boolean {
  return /\bpendenc/.test(norm);
}

function isOtherWorkItem(norm: string): boolean {
  return /\boutra us\b/.test(norm);
}

function asksRepeat(norm: string): boolean {
  return /\b(de novo|novamente|outra vez|repete|repetir)\b/.test(norm);
}

function onlyWorkItem(norm: string): string | null {
  const match = /^(?:a |e |e a |numero |us |a us )?([1-9]\d{2,8})$/.exec(norm);
  return match?.[1] ?? null;
}


class DialogueContractError extends Error {
  constructor() {
    super("contrato");
  }
}

type DialogueStage =
  | { tipo: "responder"; texto: string }
  | { tipo: "esclarecer"; texto: string; hipotese: string | null }
  | { tipo: "encerrar"; texto: string }
  | { tipo: "recuperar"; contextos: string[]; consulta: string }
  | { tipo: "ferramenta"; acao: string; valor: string; agenda?: AgendaToolHint };

type ConversationInterpretation = { etapas: DialogueStage[]; modelo: string | null };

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
  if (decision.kind === "forward" && mayNeedInterpretation(stripWake(normalizeUtterance(input.text)))) {
    decision = await clarifyUnclear(input.domain, text, decision.state, input.provider);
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
    return { decisao: "review", result: await runReview(input, decision.us, decision.repetir, decision.state) };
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
    provider: input.provider,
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
  const hint = isOtherCapability(normalized) ? null : agendaHint(interpretation);
  const planned = await takeAgendaTurn(input, session, text, true, hint);
  if (planned) {
    return planned;
  }
  const safeClose = interpretation.etapas.find((etapa): etapa is Extract<DialogueStage, { tipo: "encerrar" }> =>
    etapa.tipo === "encerrar" && !statesScheduleFact(etapa.texto));
  const factual = interpretation.etapas.some((etapa) =>
    (etapa.tipo === "responder" || etapa.tipo === "esclarecer") && statesScheduleFact(etapa.texto));
  if (factual && safeClose) {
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
  if (factual) {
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
    etapas: interpretation.etapas.filter((etapa) => !(etapa.tipo === "ferramenta" && etapa.acao === "agenda")),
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
): Promise<{ result: SpokenTurn; decisao: string }> {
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
  for (const etapa of tools) {
    const spec = toolSpec(etapa.acao);
    if (etapa.acao === "agenda") {
      continue;
    }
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
      domain: input.domain,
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
    result: finish({ status: failed ? "unavailable" : "ok", terminal: speak, speak, tool: toolName }, state, "aberta"),
  };
}

/** Uma inferência limitada. O modelo não recebe ferramentas e não executa nada. */
async function interpretConversation(
  provider: LlmProvider,
  domain: Domain,
  state: VoiceDialogue,
  text: string,
  catalog: ContextCatalog,
  now: Date,
  timeZone: string,
): Promise<ConversationInterpretation> {
  const result = await provider.complete({
    tools: [],
    responseFormat: "json",
    messages: [
      { role: "system", content: conversationPrompt() },
      ...(asksCurrentPublicFact(stripWake(normalizeUtterance(text))) ? [] : state.turns.slice(-8)).map((turn) => ({
        role: turn.papel === "usuario" ? ("user" as const) : ("assistant" as const),
        content: state.clima && !weatherIsFresh(state.clima, now) && turn.texto === state.clima.resumo
          ? "A previsão anterior expirou. Consulte novamente antes de afirmar o clima atual."
          : turn.texto.slice(0, 700),
      })),
      {
        role: "user",
        content: JSON.stringify(interpretationPayload(domain, state, text, catalog, now, timeZone)),
      },
    ],
  });
  if (result.toolCalls.length || !result.content || result.content.length > 12000) {
    throw new DialogueContractError();
  }
  let value: unknown;
  try {
    const start = result.content.indexOf("{");
    const end = result.content.lastIndexOf("}");
    if (start < 0 || end <= start) {
      throw new DialogueContractError();
    }
    value = JSON.parse(result.content.slice(start, end + 1)) as unknown;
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
  return { etapas, modelo: result.model || null };
}

function parseStages(record: Record<string, unknown>): DialogueStage[] {
  if (Array.isArray(record.etapas)) {
    return record.etapas.flatMap((item) => parseStage(item));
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
  if (record.kind === "request" && typeof record.action === "string") {
    return toolStage(record.action, record.value);
  }
  return [];
}

function parseStage(value: unknown): DialogueStage[] {
  if (!value || typeof value !== "object") {
    return [];
  }
  const stage = value as Record<string, unknown>;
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
    const contextos = stage.contextos.filter((item): item is string => typeof item === "string").slice(0, 3);
    const consulta = typeof stage.consulta === "string" ? stage.consulta.slice(0, 200) : "";
    return [{ tipo: "recuperar", contextos, consulta }];
  }
  if (stage.tipo === "ferramenta" && typeof stage.acao === "string") {
    return toolStage(stage.acao, stage.valor);
  }
  return [];
}

function toolStage(action: string, value: unknown): DialogueStage[] {
  if (action === "agenda") {
    const agenda = agendaHintFromToolValue(value);
    return agenda ? [{ tipo: "ferramenta", acao: "agenda", valor: "", agenda }] : [];
  }
  if (typeof value === "string" && value.length <= 1000) {
    return [{ tipo: "ferramenta", acao: action, valor: value }];
  }
  return [];
}

function agendaHint(interpretation: ConversationInterpretation): AgendaToolHint | null {
  for (const etapa of interpretation.etapas) {
    if (etapa.tipo === "ferramenta" && etapa.acao === "agenda" && etapa.agenda) {
      return etapa.agenda;
    }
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
    return interpretation.etapas.length === 1 && ["responder", "esclarecer"].includes(interpretation.etapas[0]!.tipo)
      ? { pronto: true, categoria: null } : { pronto: false, categoria: "contrato_invalido" };
  } catch (error) {
    return { pronto: false, categoria: error instanceof DialogueContractError ? "contrato_invalido" : error instanceof LlmProviderError ? (error.httpStatus ? `${error.category}_${error.httpStatus}` : error.category) : "falha_inferencia" };
  }
}
