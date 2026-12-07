/** Contexto temporário de uma sessão de voz. Não é a memória persistente. */

import fs from "node:fs";
import type { Domain } from "../domain/constants.js";
import type { GoogleConfig, YogurtConfig } from "../infrastructure/config.js";
import type { YogurtCall } from "../infrastructure/yogurt/client.js";
import type { LlmProvider } from "../domain/llm.js";
import { reviewWorkItemId, type ReviewReport } from "../domain/review.js";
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
} from "../domain/speech-text.js";
import { delegateReview, type ReviewExecutor, type ReviewProbe } from "./review-delegation.js";
import { answerSpokenRequest } from "./day-routine.js";
import { listPending, type WorkLogContext } from "./work-log.js";
import {
  ambiguousProposalQuestion,
  judgeUnclearSpeech,
  reviewConfirmationQuestion,
  type ReviewProposal,
} from "./utterance-interpretation.js";
import { resolveVoiceIntent, VOICE_COMMAND_UNAVAILABLE_SPEECH, type VoiceRequestResult } from "./voice-request.js";

export { normalizeUtterance };

export const SESSION_FAREWELL = "Até depois.";

export interface DialogueTurn {
  papel: "usuario" | "moah";
  texto: string;
}

export interface VoiceDialogue {
  turns: DialogueTurn[];
  assunto: string | null;
  us: string | null;
  projeto: string | null;
  pergunta: "us" | null;
  proposta: ReviewProposal | null;
  acoes: string[];
}

export type DialogueDecision =
  | { kind: "end"; speak: string | null; state: VoiceDialogue }
  | { kind: "ask"; speak: string; state: VoiceDialogue }
  | { kind: "review"; us: string; repetir: boolean; state: VoiceDialogue }
  | { kind: "pending-us"; us: string; state: VoiceDialogue }
  | { kind: "forward"; text: string; state: VoiceDialogue };

export function emptyDialogue(): VoiceDialogue {
  return { turns: [], assunto: null, us: null, projeto: null, pergunta: null, proposta: null, acoes: [] };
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
  yogurt?: YogurtConfig;
  yogurtReader?: YogurtCall;
  fetchImpl?: typeof fetch;
  review?: { probe: ReviewProbe; executor: ReviewExecutor } | null;
}): Promise<VoiceRequestResult & { conversa: "aberta" | "encerrada"; dialogo: VoiceDialogue }> {
  let decision = interpretUtterance(input.state, input.text, { context: input.context, domain: input.domain });
  if (decision.kind === "forward" && mayNeedInterpretation(stripWake(normalizeUtterance(input.text)))) {
    decision = await clarifyUnclear(input.domain, input.text, decision.state, input.provider);
  }
  if (decision.kind === "end") {
    return {
      status: "ok",
      terminal: decision.speak ?? "",
      speak: decision.speak,
      tool: null,
      conversa: "encerrada",
      dialogo: decision.state,
    };
  }
  if (decision.kind === "ask") {
    return {
      status: "ok",
      terminal: decision.speak,
      speak: decision.speak,
      tool: null,
      conversa: "aberta",
      dialogo: decision.state,
    };
  }
  if (decision.kind === "review") {
    return runReview(input, decision.us, decision.repetir, decision.state);
  }
  if (decision.kind === "pending-us") {
    const result = pendingOfWorkItem(input.context, input.domain, decision.us);
    return finish(result, decision.state, "aberta");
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
  return finish(result, state, "aberta");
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
): Promise<VoiceRequestResult & { conversa: "aberta" | "encerrada"; dialogo: VoiceDialogue }> {
  const key = `review:${usText}`;
  if (state.acoes.includes(key) && !repetir) {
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
  if (input.domain !== "imex") {
    const speak = "O review de US fica na sessão imex.";
    return Promise.resolve({
      status: "unavailable",
      terminal: speak,
      speak,
      tool: null,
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
    execucao: null,
    signal: new AbortController().signal,
    probe: input.review.probe,
    executor: input.review.executor,
  })
    .then((report) => {
      const speak = speakReview(report);
      const next = withAssistant(state, speak);
      next.acoes = [...next.acoes, key];
      return {
        status: report.status === "concluido" ? ("ok" as const) : ("unavailable" as const),
        terminal: speak,
        speak,
        tool: "review_us",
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
  const spoken = result.speak ?? result.terminal;
  return { ...result, conversa, dialogo: spoken ? withAssistant(state, spoken) : state };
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
    acoes: Array.isArray(record.acoes) ? record.acoes.filter((item): item is string => typeof item === "string") : [],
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
  if (isQuestionAbout(norm)) {
    return false;
  }
  return (
    /^(obrigad[oa]|valeu) era isso$/.test(norm) ||
    /^valeu pode encerrar$/.test(norm) ||
    /^ate depois$/.test(norm) ||
    /^ate logo$/.test(norm) ||
    /^pode descansar$/.test(norm) ||
    /^encerr[ae]r? a conversa$/.test(norm) ||
    /^pode encerrar( a conversa)?$/.test(norm)
  );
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

