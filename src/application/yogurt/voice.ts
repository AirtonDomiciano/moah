import type { Domain } from "../../domain/constants.js";
import { isDomain } from "../../domain/constants.js";
import type { VoiceRequestResult } from "../voice/voice-request.js";
import { NAO_INFORMADO, type ItemExtraido } from "./extract.js";
import {
  chooseMeeting,
  localClock,
  readYogurtMeeting,
  registerYogurtAction,
  searchYogurt,
  yesterday,
  type YogurtBrief,
  type YogurtMeetingRef,
  type YogurtRuntime,
} from "./read.js";

const DISABLED = "A consulta ao Yogurt está desligada. Use moah yogurt habilitar.";

export async function answerYogurtQuestion(runtime: YogurtRuntime, _domain: Domain, text: string): Promise<VoiceRequestResult | null> {
  const intent = yogurtIntent(text, runtime.context.timeZone, runtime.context.now());
  if (!intent) {
    return null;
  }
  if (!runtime.config.habilitado && !runtime.reader) {
    return { status: "unavailable", terminal: DISABLED, speak: DISABLED, tool: "yogurt" };
  }
  try {
    if (intent.kind === "register") {
      return await speakRegister(runtime, intent);
    }
    if (intent.kind === "search") {
      return await speakSearch(runtime, intent.text);
    }
    if (intent.kind === "transcript") {
      const chosen = await chooseMeeting(runtime, intent.selector);
      if (chosen.kind !== "one") {
        return speakChoice(chosen.kind === "many" ? chosen.meetings : [], runtime.context.timeZone);
      }
      const brief = await readYogurtMeeting(runtime, chosen.meeting.id);
      const speak = `A transcrição de ${brief.title} fica na CLI, com moah yogurt transcricao.`;
      return { status: "ok", terminal: renderBrief(brief, runtime.context.timeZone), speak, tool: "yogurt" };
    }
    const chosen = await chooseMeeting(runtime, intent.selector);
    if (chosen.kind !== "one") {
      return speakChoice(chosen.kind === "many" ? chosen.meetings : [], runtime.context.timeZone);
    }
    const brief = await readYogurtMeeting(runtime, chosen.meeting.id);
    return speakBrief(brief, intent.focus, runtime.context.timeZone);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não consegui consultar o Yogurt.";
    return { status: "unavailable", terminal: message, speak: message, tool: "yogurt" };
  }
}

type Selector =
  | { kind: "id"; id: string }
  | { kind: "latest" }
  | { kind: "day"; date: string; text: string | null }
  | { kind: "search"; text: string };

type YogurtIntent =
  | { kind: "brief"; focus: "resumo" | "decisoes" | "minhas" | "responsaveis"; selector: Selector }
  | { kind: "search"; text: string }
  | { kind: "transcript"; selector: Selector }
  | { kind: "register"; indice: number; domain: Domain | null; selector: Selector };

export function yogurtIntent(text: string, timeZone: string, now: Date): YogurtIntent | null {
  const normalized = normalize(text);
  if (!normalized || !looksLikeYogurt(normalized)) {
    return null;
  }
  const selector = selectorFrom(normalized, text, timeZone, now);
  const register = /REGISTRA A (?:ACAO|TAREFA) (\d+)/.exec(normalized);
  if (register?.[1]) {
    const domain = domainFrom(normalized);
    return { kind: "register", indice: Number(register[1]), domain, selector };
  }
  if (/ONDE FALARAM|ONDE FALOU|ONDE FALAMOS/.test(normalized)) {
    const topic = topicAfter(text);
    return topic ? { kind: "search", text: topic } : { kind: "search", text: "" };
  }
  if (/TRANSCRI/.test(normalized)) {
    return { kind: "transcript", selector };
  }
  if (/QUEM FICOU RESPONSAVEL|RESPONSAVEL POR CADA/.test(normalized)) {
    return { kind: "brief", focus: "responsaveis", selector };
  }
  if (/FICARAM COMIGO|MINHAS TAREFAS|MINHAS ACOES|TAREFAS FICARAM|ACOES FICARAM/.test(normalized)) {
    return { kind: "brief", focus: "minhas", selector };
  }
  if (/FICOU DECID|O QUE DECID|DECISOES/.test(normalized)) {
    return { kind: "brief", focus: "decisoes", selector };
  }
  return { kind: "brief", focus: "resumo", selector };
}

function looksLikeYogurt(normalized: string): boolean {
  return /ULTIMA REUNIAO|RESUM\w* .* REUNIAO|REUNIAO .* RESUM|YOGURT|DAILY|TRANSCRI|FICOU DECID|FICARAM COMIGO|FICOU RESPONSAVEL|ONDE FALARAM|ONDE FALOU|TAREFAS FICARAM|ACOES FICARAM|REGISTRA A ACAO|REGISTRA A TAREFA|MINHAS TAREFAS|MINHAS ACOES/.test(
    normalized,
  );
}

function selectorFrom(normalized: string, original: string, timeZone: string, now: Date): Selector {
  const id = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(original)?.[0];
  if (id) {
    return { kind: "id", id };
  }
  if (/ULTIMA REUNIAO/.test(normalized)) {
    return { kind: "latest" };
  }
  const today = /\bHOJE\b/.test(normalized);
  const previous = /\bONTEM\b/.test(normalized);
  if (today || previous) {
    const date = today ? civilDate(timeZone, now) : yesterday(timeZone, now);
    const text = /\bDAILY\b/.test(normalized) ? "daily" : null;
    return { kind: "day", date, text };
  }
  if (/\bDAILY\b/.test(normalized)) {
    return { kind: "search", text: "daily" };
  }
  return { kind: "latest" };
}

function civilDate(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

async function speakRegister(
  runtime: YogurtRuntime,
  intent: { indice: number; domain: Domain | null; selector: Selector },
): Promise<VoiceRequestResult> {
  if (!intent.domain) {
    const speak = "Em qual domínio salvo a ação: pessoal ou imex?";
    return { status: "ambiguous", terminal: speak, speak, tool: "yogurt" };
  }
  const chosen = await chooseMeeting(runtime, intent.selector);
  if (chosen.kind !== "one") {
    return speakChoice(chosen.kind === "many" ? chosen.meetings : [], runtime.context.timeZone);
  }
  const saved = await registerYogurtAction(runtime, {
    id: chosen.meeting.id,
    indice: intent.indice,
    domain: intent.domain,
  });
  const speak = saved.duplicate
    ? `Essa ação já está registrada em ${saved.domain}, referência ${saved.id}.`
    : `Registrei a ação ${intent.indice} como proposta em ${saved.domain}. Referência ${saved.id}.`;
  return { status: "ok", terminal: speak, speak, tool: "yogurt" };
}

async function speakSearch(runtime: YogurtRuntime, text: string): Promise<VoiceRequestResult> {
  if (!text.trim()) {
    const speak = "Sobre qual assunto devo procurar?";
    return { status: "ambiguous", terminal: speak, speak, tool: "yogurt" };
  }
  const hits = await searchYogurt(runtime, text);
  if (hits.length === 0) {
    const speak = "Não encontrei esse assunto nas reuniões do Yogurt.";
    return { status: "none", terminal: speak, speak, tool: "yogurt" };
  }
  const unique = new Map(hits.map((hit) => [hit.meetingId, hit]));
  if (unique.size > 1) {
    const meetings = [...unique.values()].map((hit) => ({
      id: hit.meetingId,
      title: hit.title,
      start: hit.start,
      end: null,
      people: [],
      recording: false,
    }));
    return speakChoice(meetings, runtime.context.timeZone);
  }
  const hit = [...unique.values()][0];
  if (!hit) {
    const speak = "Não encontrei esse assunto nas reuniões do Yogurt.";
    return { status: "none", terminal: speak, speak, tool: "yogurt" };
  }
  const when = localClock(hit.start, runtime.context.timeZone);
  const snippet = hit.snippet.replace(/\*\*/g, "").slice(0, 160);
  const speak = `Encontrei em ${hit.title}, às ${when}. ${snippet}`.trim();
  return { status: "ok", terminal: `${speak} Referência ${hit.meetingId}.`, speak, tool: "yogurt" };
}

function speakBrief(brief: YogurtBrief, focus: "resumo" | "decisoes" | "minhas" | "responsaveis", timeZone: string): VoiceRequestResult {
  const when = localClock(brief.start, timeZone);
  const reference = `Referência ${brief.id}, ${brief.title}, ${when}.`;
  if (focus === "resumo") {
    const summary = brief.summary
      ? firstSentences(stripMarkdown(brief.summary), 2)
      : "O Yogurt ainda não tem resumo desta reunião.";
    const recording = brief.recording ? " A gravação ainda está aberta." : "";
    const speak = `${brief.title}, ${when}. ${summary}${recording} ${reference}`;
    return { status: "ok", terminal: renderBrief(brief, timeZone), speak, tool: "yogurt" };
  }
  if (focus === "decisoes") {
    const speak = speakItems("Decisões", brief.extracao.decisoes, brief.extracao.sugestoes);
    return { status: brief.extracao.decisoes.length || brief.extracao.sugestoes.length ? "ok" : "none", terminal: renderBrief(brief, timeZone), speak: `${speak} ${reference}`, tool: "yogurt" };
  }
  if (focus === "minhas") {
    const speak = brief.minhasAcoes.length
      ? `Suas ações: ${brief.minhasAcoes.slice(0, 3).map((item) => item.texto).join(". ")}.`
      : "Não há ação atribuída a você. O que ficou sem responsável está como não informado.";
    return { status: brief.minhasAcoes.length ? "ok" : "none", terminal: renderBrief(brief, timeZone), speak: `${speak} ${reference}`, tool: "yogurt" };
  }
  const speak = brief.extracao.acoes.length
    ? `Responsáveis: ${brief.extracao.acoes.slice(0, 4).map((item) => `${item.responsavel}, ${item.texto}`).join(". ")}.`
    : "Não há ação combinada nesta reunião.";
  return { status: brief.extracao.acoes.length ? "ok" : "none", terminal: renderBrief(brief, timeZone), speak: `${speak} ${reference}`, tool: "yogurt" };
}

function speakItems(title: string, decisions: ItemExtraido[], suggestions: ItemExtraido[]): string {
  if (decisions.length === 0 && suggestions.length === 0) {
    return "Não há decisão explícita. Não informado.";
  }
  const decided = decisions.length ? `${title}: ${decisions.slice(0, 3).map((item) => item.texto).join(". ")}.` : "Não há decisão explícita.";
  const suggested = suggestions.length ? ` Sugestões, sem decisão: ${suggestions.slice(0, 2).map((item) => item.texto).join(". ")}.` : "";
  return `${decided}${suggested}`;
}

function speakChoice(meetings: YogurtMeetingRef[], timeZone: string): VoiceRequestResult {
  if (meetings.length === 0) {
    const speak = "Não encontrei reunião no Yogurt para esse pedido.";
    return { status: "none", terminal: speak, speak, tool: "yogurt" };
  }
  const options = meetings.slice(0, 3).map((meeting, index) => `${index + 1}, ${meeting.title}, ${localClock(meeting.start, timeZone)}`);
  const speak = `Encontrei ${meetings.length} reuniões. ${options.join(". ")}. Repita o pedido com o título.`;
  return { status: "ambiguous", terminal: speak, speak, tool: "yogurt" };
}

export function renderBrief(brief: YogurtBrief, timeZone: string): string {
  const lines = [
    `Reunião ${brief.id}`,
    `Título: ${brief.title}`,
    `Início: ${brief.start ?? NAO_INFORMADO} (${localClock(brief.start, timeZone)})`,
    `Fim: ${brief.end ?? NAO_INFORMADO}`,
    `Pessoas: ${brief.people.join(", ") || NAO_INFORMADO}`,
    `Resumo (${brief.resumoFonte}): ${brief.summary ?? NAO_INFORMADO}`,
    `Notas: ${brief.myNotes ?? NAO_INFORMADO}`,
    "Decisões:",
    ...renderItems(brief.extracao.decisoes),
    "Sugestões:",
    ...renderItems(brief.extracao.sugestoes),
    "Ações:",
    ...renderItems(brief.extracao.acoes),
    "Pontos em aberto:",
    ...renderItems(brief.extracao.abertos),
    "Processamento: local. Inferência remota: não.",
  ];
  return lines.join("\n");
}

function renderItems(items: ItemExtraido[]): string[] {
  if (items.length === 0) {
    return [`- ${NAO_INFORMADO}`];
  }
  return items.map((item, index) => {
    const when = item.citacao.timestamp ?? NAO_INFORMADO;
    const speaker = item.citacao.speaker ?? NAO_INFORMADO;
    return `- ${index + 1}. ${item.texto} | responsável: ${item.responsavel} | prazo: ${item.prazo} | ${speaker} ${when}`;
  });
}

function topicAfter(text: string): string | null {
  const match = text.match(/\bsobre\s+(.+)$/i);
  const topic = match?.[1]?.replace(/[?.!]+$/g, "").trim() ?? "";
  return topic || null;
}

function domainFrom(normalized: string): Domain | null {
  const match = /\bDOMINIO\s+(PESSOAL|IMEX|ALUAI)\b|\b(PESSOAL|IMEX|ALUAI)\b/.exec(normalized);
  const value = (match?.[1] ?? match?.[2] ?? "").toLowerCase();
  return isDomain(value) ? value : null;
}

function firstSentences(text: string, count: number): string {
  const parts = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  return parts.slice(0, count).join(" ") || text.slice(0, 280);
}

function stripMarkdown(text: string): string {
  return text.replace(/^#+\s*/gm, "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
}

function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ")
    .replace(/^MOAH\s+/, "");
}
