import os from "node:os";
import { delegateReview } from "../application/actions/review-delegation.js";
import type { ReviewReport } from "../domain/review.js";
import { reviewWorkItemId } from "../domain/review.js";
import { AppError } from "../domain/errors.js";
import { cursorReviewExecutor, cursorReviewProbe, inspectCursorReview } from "../infrastructure/review/cursor-review.js";
import { resolveReviewSettings, type ReviewConfig } from "../infrastructure/config.js";
import { one, rejectUnknown, type ParsedArgs } from "./parse-args.js";
import { readCatalogDiagnosis } from "./discovery.js";
import { printJson } from "./present.js";

export async function handleReview(parsed: ParsedArgs, review: ReviewConfig, env: NodeJS.ProcessEnv): Promise<boolean> {
  if (parsed.positionals[0] !== "review") {
    return false;
  }
  const action = parsed.positionals[1];
  const settings = resolveReviewSettings(review, env);
  if (action === "contexto") {
    if (parsed.positionals.length !== 2) {
      throw new AppError("Uso: moah review contexto.", "validation");
    }
    rejectUnknown(parsed.options, []);
    const context = await inspectCursorReview(settings, os.homedir());
    const descoberta = readCatalogDiagnosis(env, {
      configuredWorkspace: settings.workspace,
      configuredExists: context.workspaceExiste,
      cursorInstalled: context.comandoDisponivel,
      cursorAuthenticated: context.autenticado,
      skillOnCli: context.skillNaCli,
      mcpOperational: context.mcps,
    });
    const body = {
      executor: "cursor-agent",
      reviewReal: false,
      comando: settings.comando,
      workspace: settings.workspace,
      ...context,
      descoberta,
    };
    if (parsed.json) {
      printJson(body);
      return true;
    }
    process.stdout.write(renderContext(body));
    if (descoberta !== null) {
      const paths = descoberta.workspaceDescoberto.map((candidate) => candidate.relativePath);
      process.stdout.write(`workspaces-descobertos ${paths.length === 0 ? "nenhum" : paths.join(", ")}\n`);
      process.stdout.write(`selecao ${descoberta.selecaoNecessaria ? "necessaria" : "nao"}\n`);
      process.stdout.write("descoberta nao autoriza execucao\n");
    }
    return true;
  }
  if (action !== "us") {
    throw new AppError("Uso: moah review contexto, ou moah review us <número>.", "validation");
  }
  const rawUs = parsed.positionals[2];
  if (rawUs === undefined || parsed.positionals.length !== 3) {
    throw new AppError("Uso: moah review us <número> [--execucao rev_<uuid>].", "validation");
  }
  rejectUnknown(parsed.options, ["execucao", "dominio"]);
  const domain = one(parsed.options, "dominio");
  if (domain !== null && domain !== "imex") {
    throw new AppError("O review de US neste capítulo só aceita o domínio imex.", "validation");
  }
  let us: number;
  try {
    us = reviewWorkItemId(rawUs);
  } catch {
    throw new AppError("Informe o número da US, sem texto adicional.", "validation");
  }
  const controller = new AbortController();
  const onSigint = (): void => {
    controller.abort();
  };
  process.on("SIGINT", onSigint);
  try {
    const report = await delegateReview({
      us,
      execucao: one(parsed.options, "execucao"),
      signal: controller.signal,
      probe: cursorReviewProbe(settings),
      executor: cursorReviewExecutor(settings),
    });
    emitReport(report, parsed.json);
    if (report.status !== "concluido") {
      throw new AppError(report.erro ?? "Review não concluído.", "unavailable");
    }
    return true;
  } finally {
    process.off("SIGINT", onSigint);
  }
}

function emitReport(report: ReviewReport, json: boolean): void {
  if (json) {
    printJson(report);
    return;
  }
  process.stdout.write(renderReport(report));
}

function renderReport(report: ReviewReport): string {
  const lines = [
    `US ${report.us}`,
    `execucao ${report.execucao}`,
    `dominio ${report.dominio}`,
    `escopo ${report.escopo}`,
    `status ${report.status}`,
    `enviado ${report.enviado ? "sim" : "nao"}`,
    `tentativas ${report.tentativas}`,
    `reenviado nao`,
  ];
  if (report.resumo !== "") {
    lines.push(`resumo ${report.resumo}`);
  }
  if (report.prs.length === 0) {
    lines.push("prs nenhum");
  }
  for (const pr of report.prs) {
    lines.push(`pr ${pr.repositorio} ${pr.pullRequestId}${pr.url === null ? "" : ` ${pr.url}`}`);
  }
  for (const evidence of report.evidencias) {
    lines.push(`evidencia ${evidence}`);
  }
  if (report.erro !== null) {
    lines.push(`erro ${report.erro}`);
  }
  return `${lines.join("\n")}\n`;
}

function renderContext(body: {
  comando: string;
  workspace: string | null;
  comandoDisponivel: boolean;
  autenticado: boolean;
  workspaceExiste: boolean;
  devopsImex: boolean;
  arquiteturaNaLista: boolean;
  skillNaCli: boolean;
  skillForaDaCli: boolean;
  mcps: string[];
  versao: string | null;
}): string {
  return [
    "executor cursor-agent",
    "reviewReal nao",
    `comando ${body.comando}`,
    `versao ${body.versao ?? "ausente"}`,
    `disponivel ${body.comandoDisponivel ? "sim" : "nao"}`,
    `autenticado ${body.autenticado ? "sim" : "nao"}`,
    `workspace ${body.workspace ?? "ausente"}`,
    `workspaceExiste ${body.workspaceExiste ? "sim" : "nao"}`,
    `devops-imex ${body.devopsImex ? "sim" : "nao"}`,
    `arquitetura ${body.arquiteturaNaLista ? "sim" : "nao"}`,
    `skill review-us-imex ${body.skillNaCli ? "sim" : "nao"}`,
    `skill fora da CLI ${body.skillForaDaCli ? "sim" : "nao"}`,
    `mcps ${body.mcps.length === 0 ? "nenhum" : body.mcps.join(", ")}`,
    "",
  ].join("\n");
}
