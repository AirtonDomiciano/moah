import type { ReviewReport } from "./review.js";

export type AnalysisObjective = "review" | "completude" | "criterios" | "tecnica";
export interface DelegationProposal {
  id: string;
  objetivo: AnalysisObjective;
  us: string[];
  dominio: "imex";
  escopo: "analise";
  expiresAt: number;
  repetir: boolean;
}
export interface AnalysisTask {
  id: string;
  us: string;
  objetivo: AnalysisObjective;
  estado: "aguardando" | "concluido" | "falha" | "interrompido";
  enviado: boolean;
  report?: ReviewReport;
}
/** An adapter owns private persistence and process lifetime; no transcript crosses it. */
export interface AnalysisTasks {
  start(us: string, objetivo: AnalysisObjective): Promise<AnalysisTask>;
  read(id: string): Promise<AnalysisTask | null>;
}
