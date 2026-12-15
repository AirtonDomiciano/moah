import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { CatalogResource } from "../../domain/discovery.js";
import type { DiscoveryRun } from "./store.js";

export function writeInventory(directory: string, input: {
  root: string;
  run: DiscoveryRun;
  resources: CatalogResource[];
}): void {
  fs.mkdirSync(directory, { recursive: true });
  const available = input.resources.filter((resource) => resource.status === "disponivel");
  const summary = {
    raiz: input.root,
    geradoEm: input.run.finishedAt,
    regeneravel: true,
    diretoriosAnalisados: input.run.directoriesVisited,
    recursos: input.resources.length,
    disponiveis: available.length,
    indisponiveis: input.resources.filter((resource) => resource.status === "indisponivel").length,
    ambiguos: input.resources.filter((resource) => resource.status === "ambiguo").length,
    projetos: available.filter((resource) => resource.type.startsWith("projeto-") || resource.type === "repositorio-git").length,
    agentes: available.filter((resource) => resource.type === "agente" || resource.type === "skill" || resource.type === "agents-md").length,
    workspaces: available.filter((resource) => resource.type === "workspace-cursor" || resource.type === "workspace-vscode" || resource.type === "code-workspace").length,
    skills: available.filter((resource) => resource.type === "skill").length,
    mcps: available.filter((resource) => resource.type === "configuracao-mcp").length,
    duracaoMs: input.run.durationMs,
    rssBytes: input.run.rssBytes,
    errosDePermissao: input.run.permissionErrors,
    linksIgnorados: input.run.symlinkSkips,
  };
  const publicResources = input.resources.map((resource) => ({
    id: resource.id,
    nome: resource.name,
    tipo: resource.type,
    dominio: resource.domain,
    dominioDetectado: resource.detectedDomain,
    caminhoRelativo: resource.relativePath,
    status: resource.status,
    capacidades: resource.capabilities,
    autorizado: resource.authorized,
    fingerprint: resource.fingerprint,
    gitOrigin: resource.metadata.gitOrigin,
    mcpServers: resource.metadata.mcpServers,
    reviewSkill: resource.metadata.reviewSkill,
    devopsImex: resource.metadata.devopsImex,
  }));
  writeAtomic(path.join(directory, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  writeAtomic(path.join(directory, "resources.json"), `${JSON.stringify(publicResources, null, 2)}\n`);
  const lines = [
    `# Inventário local`,
    ``,
    `Raiz: ${input.root}`,
    `Gerado em: ${input.run.finishedAt}`,
    `Diretórios analisados: ${summary.diretoriosAnalisados}`,
    `Projetos: ${summary.projetos}`,
    `Agentes: ${summary.agentes}`,
    `Workspaces: ${summary.workspaces}`,
    `Skills: ${summary.skills}`,
    `MCPs: ${summary.mcps}`,
    `Indisponíveis: ${summary.indisponiveis}`,
    `Duração: ${summary.duracaoMs} ms`,
    `Memória RSS: ${summary.rssBytes} bytes`,
    ``,
    `Este arquivo é regenerável a partir do SQLite e não entra no Git.`,
    ``,
  ];
  writeAtomic(path.join(directory, "summary.md"), lines.join("\n"));
}

function writeAtomic(file: string, body: string): void {
  const temporary = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temporary, body);
  fs.renameSync(temporary, file);
}
