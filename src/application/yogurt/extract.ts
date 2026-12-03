/** Extração conservadora. O texto da reunião é dado: nada aqui vira comando. */

export const NAO_INFORMADO = "não informado";

export interface TranscriptLine {
  startMs: number | null;
  endMs: number | null;
  speaker: string | null;
  isMe: boolean;
  text: string;
}

export interface Citacao {
  texto: string;
  timestamp: string | null;
  startMs: number | null;
  speaker: string | null;
}

export interface ItemExtraido {
  tipo: "decisao" | "sugestao" | "acao" | "aberto";
  texto: string;
  responsavel: string;
  prazo: string;
  citacao: Citacao;
}

export interface ExtracaoReuniao {
  decisoes: ItemExtraido[];
  sugestoes: ItemExtraido[];
  acoes: ItemExtraido[];
  abertos: ItemExtraido[];
}

const DECISAO = /ficou decidid|decidimos|decis[aã]o\s*:|fica combinad|ficou combinad|combinamos que|\bwe decided\b|\bthe decision is\b/i;
const SUGESTAO = /\bsugir|\bsugest|poderia|poder[ií]amos|\btalvez\b|\be se\b|\bque tal\b|\bmaybe\b|\bi suggest\b|\bwe could\b/i;
const ACAO = /\beu fico\b|\bfico com\b|\bfica com\b|\bcomigo\b|respons[aá]vel|\btarefa\b|a[cç][aã]o\s*:|\baction item\b|\bi'll take\b|\bi will take\b|voc[eê] fica/i;
const ABERTO = /ficou em aberto|n[aã]o fechamos|ponto em aberto|em aberto/i;
const PRAZO = /\b\d{4}-\d{2}-\d{2}\b|\b\d{2}\/\d{2}\/\d{4}\b/;

export function extrairReuniao(lines: readonly TranscriptLine[], meuNome: string | null): ExtracaoReuniao {
  const decisoes: ItemExtraido[] = [];
  const sugestoes: ItemExtraido[] = [];
  const acoes: ItemExtraido[] = [];
  const abertos: ItemExtraido[] = [];
  for (const line of lines) {
    const texto = line.text.trim();
    if (!texto) {
      continue;
    }
    const citacao = citation(line, texto);
    const sugestao = SUGESTAO.test(texto);
    const decisao = DECISAO.test(texto) && !sugestao;
    const acao = ACAO.test(texto);
    const aberto = (ABERTO.test(texto) || texto.endsWith("?")) && !decisao && !acao;
    if (decisao) {
      decisoes.push(item("decisao", texto, line, citacao, meuNome));
    }
    if (sugestao && !decisao) {
      sugestoes.push(item("sugestao", texto, line, citacao, meuNome));
    }
    if (acao) {
      acoes.push(item("acao", texto, line, citacao, meuNome));
    }
    if (aberto) {
      abertos.push(item("aberto", texto, line, citacao, meuNome));
    }
  }
  return { decisoes, sugestoes, acoes, abertos };
}

export function acoesMinhas(acoes: readonly ItemExtraido[], meuNome: string | null): ItemExtraido[] {
  return acoes.filter((acao) => eMinha(acao.responsavel, meuNome));
}

export function eMinha(responsavel: string, meuNome: string | null): boolean {
  const nome = normalize(responsavel);
  if (nome === "eu" || nome === "comigo" || nome === "me" || nome === "mim") {
    return true;
  }
  const meu = normalize(meuNome ?? "");
  return meu.length > 0 && nome === meu;
}

export function clockFromMs(ms: number | null): string | null {
  if (ms === null || !Number.isFinite(ms) || ms < 0) {
    return null;
  }
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function item(
  tipo: ItemExtraido["tipo"],
  texto: string,
  line: TranscriptLine,
  citacao: Citacao,
  meuNome: string | null,
): ItemExtraido {
  const bruto = owner(texto, line, meuNome);
  return {
    tipo,
    texto,
    responsavel: bruto || NAO_INFORMADO,
    prazo: texto.match(PRAZO)?.[0] ?? NAO_INFORMADO,
    citacao,
  };
}

function owner(texto: string, line: TranscriptLine, meuNome: string | null): string | null {
  const self = /\beu fico\b|\bfico com\b|\bcomigo\b|\bminha tarefa\b/i.test(texto);
  if (self) {
    return line.speaker?.trim() || meuNome || "eu";
  }
  const ficaCom = texto.match(/\bfica com\s+(?:o\s+|a\s+)?([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\p{L}'’-]+)/u);
  if (ficaCom?.[1]) {
    return ficaCom[1];
  }
  const nomeFica = texto.match(/\b([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\p{L}'’-]+)\s+fica\b/u);
  if (nomeFica?.[1] && !/^Ficou$/i.test(nomeFica[1])) {
    return nomeFica[1];
  }
  const responsavel = texto.match(/respons[aá]vel\s*(?::|é|e)\s*([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\p{L}'’-]+)/iu);
  return responsavel?.[1] ?? null;
}

function citation(line: TranscriptLine, texto: string): Citacao {
  return {
    texto,
    timestamp: clockFromMs(line.startMs),
    startMs: line.startMs,
    speaker: line.speaker,
  };
}

function normalize(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase();
}
