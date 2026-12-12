/** Conservative offline fallback. Never calls an inference provider. */
import type { Domain } from "../../domain/constants.js";
import type { LlmProvider } from "../../domain/llm.js";
import { extractWorkItemIds, normalizeUtterance, stripWake, mentionsReview, looksLikeReviewToken, pointsAtContext } from "../../domain/speech-text.js";
import type { VoiceDialogue } from "./dialogue-state.js";
export type ReviewProposal = { intencao: "review_us"; us: string };
export type UnclearJudgement = { action: "propose"; us: string } | { action: "clarify"; speak: string };
export function reviewConfirmationQuestion(us: string): string { return `Airton, você quer que eu faça o code review da US ${us}?`; }
export function ambiguousProposalQuestion(us: string): string { return `Não entendi. Você quer que eu faça o code review da US ${us}?`; }
export async function judgeUnclearSpeech(input: { provider: LlmProvider | null; domain: Domain; text: string; state: VoiceDialogue }): Promise<UnclearJudgement> {
  const norm = stripWake(normalizeUtterance(input.text));
  const ids = extractWorkItemIds(norm);
  const reviewish = mentionsReview(norm) || norm.split(" ").some(looksLikeReviewToken);
  const us = ids.length === 1 ? ids[0] : reviewish && ids.length === 0 && pointsAtContext(norm) ? input.state.us : null;
  if (reviewish && us) return { action: "propose", us };
  return { action: "clarify", speak: clarifyFromIds(ids) };
}
function clarifyFromIds(ids: string[]): string {
  if (ids.length === 1) {
    return `Não entendi o que você quer com a US ${ids[0]}.`;
  }
  if (ids.length > 1) {
    return "Não entendi qual US.";
  }
  return "Não entendi o pedido. Pode repetir?";
}
