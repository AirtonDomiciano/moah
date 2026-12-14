/** Ephemeral session state. No file IO or interpretation lives here. */
import { isDomain, type Domain } from "../../domain/constants.js";
import type { DelegationProposal, AnalysisObjective } from "../../domain/dialogue-actions.js";
import type { ReviewProposal } from "./utterance-interpretation.js";
import { parseAgendaPending, type AgendaPending } from "../agenda/agenda-voice.js";
import { parseWeatherSnapshot, type WeatherSnapshot } from "../agenda/weather-dialogue.js";
import type { VoiceRequestResult } from "../voice/voice-request.js";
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
  dominio?: Domain;
  delegacaoPendente?: DelegationProposal | null;
  delegacaoAssunto?: { objetivo: AnalysisObjective; solicitado: boolean } | null;
  consulta?: { acao: string; valor: string; contexto: Domain } | null;
  tarefas?: Array<{ id: string; us: string; objetivo: AnalysisObjective }>;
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

export function finish(
  result: VoiceRequestResult,
  state: VoiceDialogue,
  conversa: "aberta" | "encerrada",
  memory?: string,
): VoiceRequestResult & { conversa: "aberta" | "encerrada"; dialogo: VoiceDialogue } {
  if (conversa === "encerrada") return { ...result, conversa, dialogo: emptyDialogue() };
  const spoken = memory ?? result.speak ?? result.terminal;
  const dialogo = spoken ? withAssistant(state, spoken) : cloneDialogue(state);
  dialogo.ultimoResultado = {
    ferramenta: result.tool,
    status: result.status,
    resumo: spoken.slice(0, 400),
  };
  return { ...result, conversa, dialogo };
}

export function withAssistant(state: VoiceDialogue, texto: string): VoiceDialogue {
  const next = cloneDialogue(state);
  const turns: DialogueTurn[] = [...next.turns, { papel: "moah", texto }];
  next.turns = turns.slice(-12);
  return next;
}

export function pushTurn(state: VoiceDialogue, usuario: string, moah: string | null): VoiceDialogue {
  const turns: DialogueTurn[] = [...state.turns, { papel: "usuario", texto: usuario }];
  if (moah) {
    turns.push({ papel: "moah", texto: moah });
  }
  return { ...state, turns: turns.slice(-12) };
}

export function cloneDialogue(state: VoiceDialogue): VoiceDialogue {
  return {
    ...(state.dominio ? { dominio: state.dominio } : {}),
    delegacaoPendente: state.delegacaoPendente ? { ...state.delegacaoPendente, us: [...state.delegacaoPendente.us] } : null,
    delegacaoAssunto: state.delegacaoAssunto ? { ...state.delegacaoAssunto } : null,
    consulta: state.consulta ? { ...state.consulta } : null,
    tarefas: state.tarefas?.map(task => ({ ...task })) ?? [],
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

export function parseDialogue(value: unknown): VoiceDialogue {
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
    ...parseSessionMetadata(record),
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

function parseSessionMetadata(record: Record<string, unknown>): Partial<VoiceDialogue> {
  const result: Partial<VoiceDialogue> = {};
  if (typeof record.dominio === "string" && isDomain(record.dominio)) result.dominio = record.dominio;
  const validObjective = (value: unknown): value is AnalysisObjective => typeof value === "string" && ["review", "completude", "criterios", "tecnica"].includes(value);
  const pending = record.delegacaoPendente as Partial<DelegationProposal> | null;
  if (pending && typeof pending.id === "string" && /^prop_[a-f0-9-]{36}$/.test(pending.id) && validObjective(pending.objetivo) && Array.isArray(pending.us) && pending.us.length > 0 && pending.us.length <= 10 && pending.us.every(id => typeof id === "string" && /^[1-9]\d{0,8}$/.test(id)) && pending.dominio === "imex" && pending.escopo === "analise" && typeof pending.expiresAt === "number" && typeof pending.repetir === "boolean") {
    result.delegacaoPendente = pending as DelegationProposal;
  }
  const subject = record.delegacaoAssunto as { objetivo?: unknown; solicitado?: unknown } | null;
  if (subject && validObjective(subject.objetivo) && typeof subject.solicitado === "boolean") result.delegacaoAssunto = { objetivo: subject.objetivo, solicitado: subject.solicitado };
  const query = record.consulta as { acao?: unknown; valor?: unknown; contexto?: unknown } | null;
  if (query && typeof query.acao === "string" && typeof query.valor === "string" && query.valor.length <= 1000 && typeof query.contexto === "string" && isDomain(query.contexto)) result.consulta = { acao: query.acao, valor: query.valor, contexto: query.contexto };
  if (Array.isArray(record.tarefas)) result.tarefas = record.tarefas.flatMap(task => task && typeof task.id === "string" && /^rev_[a-f0-9-]{36}$/.test(task.id) && typeof task.us === "string" && /^[1-9]\d{0,8}$/.test(task.us) && validObjective(task.objetivo) ? [{ id: task.id, us: task.us, objetivo: task.objetivo }] : []).slice(-40);
  return result;
}

