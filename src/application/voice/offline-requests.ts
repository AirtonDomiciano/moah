/** Local shortcuts and conservative offline requests. No LLM, storage or executor. */
import type { Domain } from "../../domain/constants.js";
import type { WorkLogContext } from "../memory/work-log.js";
import { resolveVoiceIntent, VOICE_COMMAND_UNAVAILABLE_SPEECH } from "./voice-request.js";
import { cloneDialogue, emptyDialogue, pushTurn, withAssistant, type DialogueDecision, type VoiceDialogue } from "../conversation/dialogue-state.js";
import {
  extractWorkItemIds,
  hasUnknownToken,
  isAmbiguousUtterance,
  isConfirmUtterance,
  isExplicitReviewRequest,
  isRefusalUtterance,
  looksLikeReviewToken,
  mentionsReview,
  normalizeUtterance,
  pointsAtContext,
  stripWake,
} from "../../domain/speech-text.js";
import {
  ambiguousProposalQuestion,
  judgeUnclearSpeech,
  reviewConfirmationQuestion,
} from "../conversation/utterance-interpretation.js";

export const SESSION_FAREWELL = "Até depois.";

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
  if (wantsReview(active) && !original.endsWith("?")) {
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
  if (isConfirmUtterance(norm)) {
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
    const speak = reviewConfirmationQuestion(corrected);
    const next = { ...state, us: corrected, proposta: { ...proposta, us: corrected } };
    return { kind: "ask", speak, state: pushTurn(next, original, speak) };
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

export function isTopicChange(intent: ReturnType<typeof resolveVoiceIntent>): boolean {
  if (intent.kind === "none") {
    return false;
  }
  if (intent.kind === "unavailable") {
    return intent.speak !== VOICE_COMMAND_UNAVAILABLE_SPEECH;
  }
  return true;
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

export function clarifyUnclear(
  text: string,
  state: VoiceDialogue,
): DialogueDecision {
  const judged = judgeUnclearSpeech({ text, state });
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

export function isClosingUtterance(norm: string): boolean {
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

export function asksRepeat(norm: string): boolean {
  return /\b(de novo|novamente|outra vez|repete|repetir)\b/.test(norm);
}

function onlyWorkItem(norm: string): string | null {
  const match = /^(?:a |e |e a |numero |us |a us )?([1-9]\d{2,8})$/.exec(norm);
  return match?.[1] ?? null;
}
