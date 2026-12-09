/** O modelo propõe. Este módulo só aceita JSON compatível com o que a fala sustenta. */

import type { Domain } from "../../domain/constants.js";
import type { LlmProvider } from "../../domain/llm.js";
import {
  extractWorkItemIds,
  INTERPRETATION_TASK,
  normalizeUtterance,
  pointsAtContext,
  stripWake,
} from "../../domain/speech-text.js";
import { SimulatorProvider } from "../../infrastructure/llm/simulator.js";
import type { VoiceDialogue } from "../voice/voice-dialogue.js";

export type ReviewProposal = { intencao: "review_us"; us: string };

export type UnclearJudgement = { action: "propose"; us: string } | { action: "clarify"; speak: string };

export function reviewConfirmationQuestion(us: string): string {
  return `Airton, você quer que eu faça o code review da US ${us}?`;
}

export function ambiguousProposalQuestion(us: string): string {
  return `Não entendi. Você quer que eu faça o code review da US ${us}?`;
}

export async function judgeUnclearSpeech(input: {
  provider: LlmProvider | null;
  domain: Domain;
  text: string;
  state: VoiceDialogue;
}): Promise<UnclearJudgement> {
  const norm = stripWake(normalizeUtterance(input.text));
  const localIds = extractWorkItemIds(norm);
  const model = input.provider ?? new SimulatorProvider();
  let content = "";
  try {
    const completion = await model.complete({
      messages: [
        { role: "system", content: systemPrompt(input.domain) },
        { role: "user", content: userPayload(input.text, input.state) },
      ],
      tools: [],
    });
    content = completion.content ?? "";
  } catch {
    return { action: "clarify", speak: clarifyFromIds(localIds) };
  }
  const parsed = parseProposal(content);
  if (!parsed || parsed.intencao !== "review_us" || (parsed.confianca !== "clara" && parsed.confianca !== "provavel")) {
    return { action: "clarify", speak: clarifyFromIds(localIds) };
  }
  if (localIds.length > 1) {
    return { action: "clarify", speak: "Não entendi qual US." };
  }
  if (!usIsSupported(parsed.us, norm, input.state)) {
    return { action: "clarify", speak: clarifyFromIds(localIds) };
  }
  return { action: "propose", us: parsed.us };
}

function systemPrompt(domain: Domain): string {
  return [
    INTERPRETATION_TASK,
    `Domínio da sessão: ${domain}.`,
    "Responda somente um JSON com as chaves intencao, us e confianca.",
    'intencao é "review_us" ou null.',
    "us é o número da US que aparece na fala ou, se a fala apontar para a US da sessão, esse número. Senão, null.",
    'confianca é "clara", "provavel" ou "insuficiente".',
    "Use clara só quando o pedido de code review está explícito.",
    "Use provavel quando a US e o review parecem ser o assunto, mas alguma palavra pode ter sido transcrita errada.",
    "Use insuficiente quando seria preciso inventar a ação.",
    "Não invente US. Não explique.",
  ].join("\n");
}

function userPayload(text: string, state: VoiceDialogue): string {
  return JSON.stringify({
    fala: text.slice(0, 500),
    usSessao: state.us,
    assunto: state.assunto,
    turnos: state.turns.slice(-6).map((turn) => ({ papel: turn.papel, texto: turn.texto.slice(0, 300) })),
  });
}

function parseProposal(content: string): { intencao: string | null; us: string; confianca: string } | null {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return null;
  }
  let body: unknown;
  try {
    body = JSON.parse(content.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
  if (!body || typeof body !== "object") {
    return null;
  }
  const record = body as Record<string, unknown>;
  const intencao = record.intencao === null || record.intencao === "review_us" ? record.intencao : null;
  if (record.intencao !== null && record.intencao !== "review_us") {
    return { intencao: null, us: "", confianca: "insuficiente" };
  }
  const confianca = record.confianca === "clara" || record.confianca === "provavel" || record.confianca === "insuficiente" ? record.confianca : "";
  if (!confianca) {
    return null;
  }
  const us = readUs(record.us);
  return { intencao, us, confianca };
}

function readUs(value: unknown): string {
  if (typeof value === "number" && Number.isInteger(value)) {
    return String(value);
  }
  if (typeof value !== "string") {
    return "";
  }
  return /^[1-9]\d{2,8}$/.test(value) ? value : "";
}

function usIsSupported(us: string, norm: string, state: VoiceDialogue): boolean {
  if (!/^[1-9]\d{2,8}$/.test(us)) {
    return false;
  }
  if (norm.includes(us)) {
    return true;
  }
  return state.us === us && pointsAtContext(norm);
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
