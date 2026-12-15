export const REVIEW_SCOPE = "analise" as const;

export const REVIEW_STATUSES = [
  "concluido",
  "falha",
  "indisponivel",
  "autenticacao",
  "timeout",
  "resposta_invalida",
  "cancelado",
  "desconhecido",
] as const;

export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export interface ReviewRequest {
  execucao: string;
  dominio: "imex";
  us: number;
  escopo: typeof REVIEW_SCOPE;
  objetivo?: "completude" | "criterios" | "tecnica";
}

export interface ReviewPullRequest {
  repositorio: string;
  pullRequestId: number;
  url: string | null;
}

export interface ReviewReport {
  execucao: string;
  dominio: "imex";
  us: number;
  escopo: typeof REVIEW_SCOPE;
  status: ReviewStatus;
  prs: ReviewPullRequest[];
  resumo: string;
  evidencias: string[];
  erro: string | null;
  enviado: boolean;
  tentativas: number;
  reenviado: false;
}

const EXECUTION_ID = /^rev_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function reviewExecutionId(value: string): string {
  if (!EXECUTION_ID.test(value)) {
    throw new Error("identificador");
  }
  return value;
}

export function reviewWorkItemId(value: string): number {
  if (!/^[1-9][0-9]{0,8}$/.test(value)) {
    throw new Error("us");
  }
  return Number(value);
}
