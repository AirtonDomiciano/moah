/** Catálogo extensível de contextos. O prompt central não cita nomes. */

import type { Domain } from "../../domain/constants.js";

export type Confirmation = "allow" | "ask" | "deny";

export interface ContextRecord {
  id: string;
  descricao: string;
  fonte: string;
  capacidades: readonly string[];
  dominios: readonly Domain[];
  privado: boolean;
}

export interface ContextMemory {
  fonte: string;
  read(consulta: string): string | null;
}

export interface ContextCatalog {
  contextos: ContextRecord[];
  memorias: ContextMemory[];
}

export interface ToolSpec {
  id: string;
  descricao: string;
  confirmacao: Confirmation;
  escopo: "geral" | "contexto";
}

export interface CatalogEntry {
  id: string;
  descricao: string;
  fonte: string;
  capacidades: readonly string[];
  dominios: readonly Domain[];
  privado: boolean;
}

export interface MemoryRead {
  id: string;
  texto: string;
}

export interface MemoryAccess {
  lidos: MemoryRead[];
  indisponiveis: string[];
  semMemoria: string[];
  desconhecidos: string[];
}

export const TOOL_SPECS: readonly ToolSpec[] = [
  { id: "weather", descricao: "consultar previsão do tempo hoje ou amanhã; valor: cidade explícita ou vazio", confirmacao: "allow", escopo: "geral" },
  { id: "clock", descricao: "dizer as horas", confirmacao: "allow", escopo: "geral" },
  { id: "agenda", descricao: "ler a agenda", confirmacao: "allow", escopo: "geral" },
  { id: "pending", descricao: "listar pendências", confirmacao: "allow", escopo: "geral" },
  { id: "checkpoint", descricao: "dizer onde paramos", confirmacao: "allow", escopo: "geral" },
  { id: "summary", descricao: "resumir um dia", confirmacao: "allow", escopo: "geral" },
  { id: "day", descricao: "montar o resumo do dia", confirmacao: "allow", escopo: "geral" },
  { id: "yogurt", descricao: "consultar reunião do Yogurt", confirmacao: "allow", escopo: "geral" },
  { id: "reminder", descricao: "criar lembrete local", confirmacao: "allow", escopo: "geral" },
  { id: "review", descricao: "encaminhar code review", confirmacao: "ask", escopo: "contexto" },
  { id: "web", descricao: "pesquisar na internet", confirmacao: "deny", escopo: "geral" },
];

const ID = /^[a-z][a-z0-9-]{1,31}$/;

export function defaultContextCatalog(): ContextCatalog {
  return {
    contextos: [
      {
        id: "imex",
        descricao: "Trabalho na Imex",
        fonte: "ledger:imex",
        capacidades: ["pending", "checkpoint", "summary", "agenda", "review"],
        dominios: ["imex"],
        privado: true,
      },
      {
        id: "aluai",
        descricao: "Trabalho na Aluai",
        fonte: "ledger:aluai",
        capacidades: ["pending", "checkpoint", "summary", "agenda"],
        dominios: ["aluai"],
        privado: true,
      },
      {
        id: "ingles",
        descricao: "Estudo de inglês",
        fonte: "memoria:ingles",
        capacidades: [],
        dominios: ["pessoal"],
        privado: true,
      },
    ],
    memorias: [
      { fonte: "ledger:imex", read: () => null },
      { fonte: "ledger:aluai", read: () => null },
      { fonte: "memoria:ingles", read: () => null },
    ],
  };
}

export function extendCatalog(base: ContextCatalog, contexto: ContextRecord, memoria: ContextMemory): ContextCatalog {
  if (!ID.test(contexto.id) || base.contextos.some((item) => item.id === contexto.id)) {
    return base;
  }
  return {
    contextos: [...base.contextos, contexto],
    memorias: [...base.memorias, memoria],
  };
}

export function catalogView(catalog: ContextCatalog): CatalogEntry[] {
  return catalog.contextos.map((item) => ({
    id: item.id,
    descricao: item.descricao,
    fonte: item.fonte,
    capacidades: item.capacidades,
    dominios: item.dominios,
    privado: item.privado,
  }));
}

export function toolSpec(id: string): ToolSpec | null {
  return TOOL_SPECS.find((item) => item.id === id) ?? null;
}

export function contextsCited(norm: string, catalog: ContextCatalog): string[] {
  return catalog.contextos.filter((item) => new RegExp(`\\b${item.id}\\b`).test(norm)).map((item) => item.id);
}

export function toolAllowed(catalog: ContextCatalog, action: string, domain: Domain): boolean {
  const spec = toolSpec(action);
  if (!spec) return false;
  if (spec.escopo === "geral") return true;
  const owners = catalog.contextos.filter((item) => item.capacidades.includes(action));
  return owners.some((item) => item.dominios.includes(domain));
}

export function readContexts(catalog: ContextCatalog, ids: string[], consulta: string, domain: Domain): MemoryAccess {
  const access: MemoryAccess = { lidos: [], indisponiveis: [], semMemoria: [], desconhecidos: [] };
  const seen = new Set<string>();
  for (const id of ids) {
    if (!ID.test(id) || seen.has(id)) {
      continue;
    }
    seen.add(id);
    const record = catalog.contextos.find((item) => item.id === id);
    if (!record) {
      access.desconhecidos.push(id);
      continue;
    }
    if (!record.dominios.includes(domain)) {
      access.indisponiveis.push(id);
      continue;
    }
    const memory = catalog.memorias.find((item) => item.fonte === record.fonte);
    const texto = memory?.read(consulta.slice(0, 200)) ?? null;
    if (!texto?.trim()) {
      access.semMemoria.push(id);
      continue;
    }
    access.lidos.push({ id, texto: texto.trim().slice(0, 500) });
  }
  return access;
}
