import { createHash, randomUUID } from "node:crypto";

export const DISCOVERY_DOMAINS = ["imex", "aluai", "pessoal", "agentes", "nao-classificado"] as const;
export type DiscoveryDomain = (typeof DISCOVERY_DOMAINS)[number];

export const RESOURCE_TYPES = [
  "diretorio",
  "repositorio-git",
  "projeto-node",
  "projeto-typescript",
  "projeto-python",
  "projeto-dotnet",
  "projeto-angular",
  "projeto-react",
  "projeto-nestjs",
  "agente",
  "workspace-cursor",
  "workspace-vscode",
  "code-workspace",
  "configuracao-mcp",
  "skill",
  "agents-md",
  "documentacao-arquitetura",
  "ferramenta",
  "docker-compose",
  "modelo-ia",
] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const RESOURCE_STATUSES = ["disponivel", "indisponivel", "ambiguo"] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];

export const PROJECT_TYPES = [
  "projeto-node",
  "projeto-typescript",
  "projeto-python",
  "projeto-dotnet",
  "projeto-angular",
  "projeto-react",
  "projeto-nestjs",
  "repositorio-git",
] as const;

export const AGENT_TYPES = ["agente", "skill", "agents-md", "workspace-cursor", "configuracao-mcp"] as const;

export const IGNORED_DIRECTORY_NAMES = new Set([
  "node_modules",
  "dist",
  "build",
  ".angular",
  ".venv",
  "__pycache__",
  "caches",
  ".cache",
  "$RECYCLE.BIN",
  "System Volume Information",
  ".Trash-1000",
]);

export const FULL_SCAN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const WATCH_DEBOUNCE_MS = 1_500;
export const WATCH_RECONCILE_MS = 15 * 60 * 1000;
export const WALK_CONCURRENCY = 6;
export const SSD_MOUNT = "/media/projetos";
export const SSD_DATA_DIR = "/media/projetos/Agents/moah-data";

export interface ResourceMetadata {
  gitOrigin: string | null;
  gitHead: string | null;
  packageName: string | null;
  indicators: string[];
  mcpServers: string[];
  devopsImex: boolean;
  reviewSkill: boolean;
  envPresent: boolean;
  permissionDenied: boolean;
  symlink: boolean;
  symlinkOutside: boolean;
  symlinkTarget: string | null;
  modelFormats: string[];
  modelCount: number;
  signals: string[];
  ambiguousCandidates: string[];
}

export interface Observation {
  name: string;
  type: ResourceType;
  domain: DiscoveryDomain;
  relativePath: string;
  capabilities: string[];
  metadata: ResourceMetadata;
  inodeKey: string | null;
  fingerprint: string;
}

export interface CatalogResource {
  id: string;
  rootId: string;
  name: string;
  type: ResourceType;
  domain: DiscoveryDomain;
  detectedDomain: DiscoveryDomain;
  relativePath: string;
  fingerprint: string;
  capabilities: string[];
  metadata: ResourceMetadata;
  status: ResourceStatus;
  discoveredAt: string;
  updatedAt: string;
  verifiedAt: string;
  inodeKey: string | null;
  authorized: boolean;
}

export interface SkillFact {
  name: string;
  relativePath: string;
  inodeKey: string | null;
  review: boolean;
}

export interface FileFact {
  name: string;
  relativePath: string;
  inodeKey: string | null;
}

export interface DirectoryFacts {
  relativePath: string;
  inodeKey: string | null;
  symlink: boolean;
  symlinkOutside: boolean;
  symlinkTarget: string | null;
  permissionDenied: boolean;
  hasPackageJson: boolean;
  packageName: string | null;
  packageDependencies: string[];
  packageBin: boolean;
  pythonName: string | null;
  hasPython: boolean;
  hasGit: boolean;
  gitOrigin: string | null;
  gitHead: string | null;
  hasTsconfig: boolean;
  hasAngular: boolean;
  hasNest: boolean;
  hasDotnet: boolean;
  hasDockerCompose: boolean;
  hasArchitectureDocs: boolean;
  hasVscode: boolean;
  hasCursorDir: boolean;
  hasAgentsMd: boolean;
  envPresent: boolean;
  modelFormats: string[];
  modelCount: number;
  ollamaLayout: boolean;
  domainRoot: boolean;
  mcpServers: string[];
  mcp: FileFact | null;
  skills: SkillFact[];
  workspaces: FileFact[];
  agentsMd: FileFact | null;
  indicators: string[];
}

export interface ResourceUpdate {
  id: string;
  observation: Observation;
  discoveredAt: string;
  updatedAt: string;
  verifiedAt: string;
  renamed: boolean;
  moved: boolean;
  restored: boolean;
}

export interface ResourceInsert {
  id: string;
  observation: Observation;
  discoveredAt: string;
  status: ResourceStatus;
}

export interface ReconcilePlan {
  updates: ResourceUpdate[];
  inserts: ResourceInsert[];
  unavailableIds: string[];
  ambiguousIds: string[];
}

export interface CursorCandidate {
  id: string;
  relativePath: string;
  name: string;
  domain: DiscoveryDomain;
  signals: string[];
  authorized: boolean;
}

export interface CursorDiagnosis {
  workspaceDescoberto: CursorCandidate[];
  workspaceAutorizado: CursorCandidate | null;
  workspaceConfigurado: string | null;
  workspaceConfiguradoExiste: boolean;
  cursorInstalado: boolean;
  cursorAutenticado: boolean;
  skillEncontrada: boolean;
  skillDisponivelNaCli: boolean;
  mcpConfigurado: string[];
  mcpOperacional: string[];
  selecaoNecessaria: boolean;
  descobertaNaoAutorizaExecucao: true;
}

export function isDiscoveryDomain(value: string): value is DiscoveryDomain {
  return (DISCOVERY_DOMAINS as readonly string[]).includes(value);
}

export function isResourceType(value: string): value is ResourceType {
  return (RESOURCE_TYPES as readonly string[]).includes(value);
}

export function emptyMetadata(): ResourceMetadata {
  return {
    gitOrigin: null,
    gitHead: null,
    packageName: null,
    indicators: [],
    mcpServers: [],
    devopsImex: false,
    reviewSkill: false,
    envPresent: false,
    permissionDenied: false,
    symlink: false,
    symlinkOutside: false,
    symlinkTarget: null,
    modelFormats: [],
    modelCount: 0,
    signals: [],
    ambiguousCandidates: [],
  };
}

export function classifyDomain(relativePath: string): DiscoveryDomain {
  const segment = relativePath.split("/").find((part) => part.length > 0) ?? "";
  switch (segment) {
    case "IMEX":
      return "imex";
    case "Aluai":
      return "aluai";
    case "Projetos":
      return "pessoal";
    case "Airton System":
      return "pessoal";
    case "Agents":
      return "agentes";
    default:
      return "nao-classificado";
  }
}

export function isIgnoredDirectoryName(name: string): boolean {
  return IGNORED_DIRECTORY_NAMES.has(name) || name === ".git";
}

export function isPersistencePath(relativePath: string): boolean {
  return relativePath === "Agents/moah-data" || relativePath.startsWith("Agents/moah-data/");
}

export function isIgnoredWatchRelative(relativePath: string): boolean {
  return relativePath.split(/[/\\]/).some((part) => isIgnoredDirectoryName(part) || part === "moah-data");
}

export function redactUrl(value: string): string {
  const trimmed = value.trim().slice(0, 500);
  try {
    const url = new URL(trimmed);
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return trimmed.replace(/\/\/([^/\s@:]+:[^/\s@]+@)/g, "//");
  }
}

export function gitOriginFromConfig(text: string): string | null {
  let section = "";
  for (const line of text.split(/\r?\n/)) {
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (header?.[1]) {
      section = header[1].trim().toLowerCase();
      continue;
    }
    if (section !== 'remote "origin"') {
      continue;
    }
    const url = /^\s*url\s*=\s*(.*?)\s*$/.exec(line);
    if (url?.[1]) {
      return redactUrl(url[1]);
    }
  }
  return null;
}

export function gitHeadLabel(head: string, refBody: string | null): string | null {
  const line = head.split(/\r?\n/)[0]?.trim() ?? "";
  if (line.startsWith("ref:")) {
    const ref = line.slice(4).trim();
    const branch = ref.replace(/^refs\/heads\//, "").slice(0, 120);
    const commit = refBody?.split(/\r?\n/)[0]?.trim() ?? "";
    if (/^[0-9a-f]{7,40}$/i.test(commit)) {
      return `${branch}@${commit.slice(0, 12)}`;
    }
    return branch || null;
  }
  if (/^[0-9a-f]{7,40}$/i.test(line)) {
    return line.slice(0, 12);
  }
  return null;
}

export function mcpServerNames(value: unknown): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return [];
  }
  const record = value as Record<string, unknown>;
  const servers = record.mcpServers ?? record.servers;
  if (typeof servers !== "object" || servers === null || Array.isArray(servers)) {
    return [];
  }
  return Object.keys(servers)
    .filter((name) => name.trim() !== "" && name.length <= 80)
    .slice(0, 40)
    .sort();
}

export function isDotnetProjectFile(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith(".csproj") || lower.endsWith(".fsproj") || lower.endsWith(".sln");
}

export function isModelFile(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith(".gguf") || lower.endsWith(".safetensors") || lower.endsWith(".onnx");
}

export function isCodeWorkspaceFile(name: string): boolean {
  return name.toLowerCase().endsWith(".code-workspace");
}

export function isEnvFile(name: string): boolean {
  return name === ".env" || name.startsWith(".env.");
}

export function isDomainRoot(relativePath: string): boolean {
  return !relativePath.includes("/") && classifyDomain(relativePath) !== "nao-classificado";
}

export function directorySignature(input: {
  inodeKey: string;
  mtimeMs: number;
  names: string[];
  indicatorMtimes: Array<{ name: string; mtimeMs: number }>;
}): string {
  const names = [...input.names].sort();
  const indicators = [...input.indicatorMtimes].sort((left, right) => left.name.localeCompare(right.name));
  return sha256(
    JSON.stringify({
      inodeKey: input.inodeKey,
      mtimeMs: input.mtimeMs,
      names,
      indicators,
    }),
  );
}

export function interpretFacts(facts: DirectoryFacts): Observation[] {
  const domain = classifyDomain(facts.relativePath);
  const capabilities = new Set<string>();
  const indicators = [...facts.indicators].sort();
  if (facts.hasGit) capabilities.add("git");
  if (facts.hasPackageJson) capabilities.add("node");
  if (facts.hasTsconfig || facts.packageDependencies.includes("typescript")) capabilities.add("typescript");
  if (facts.hasPython) capabilities.add("python");
  if (facts.hasDotnet) capabilities.add("dotnet");
  if (facts.hasAngular || facts.packageDependencies.includes("@angular/core")) capabilities.add("angular");
  if (facts.packageDependencies.includes("react")) capabilities.add("react");
  if (facts.hasNest || facts.packageDependencies.includes("@nestjs/core")) capabilities.add("nestjs");
  if (facts.hasDockerCompose) capabilities.add("docker-compose");
  if (facts.packageBin) capabilities.add("ferramenta");
  if (facts.hasArchitectureDocs) capabilities.add("documentacao-arquitetura");
  if (facts.hasVscode) capabilities.add("workspace-vscode");
  if (facts.hasCursorDir) capabilities.add("workspace-cursor");
  if (facts.hasAgentsMd || facts.skills.length > 0 || facts.hasCursorDir) capabilities.add("agente");
  if (facts.hasAgentsMd) capabilities.add("agents-md");
  if (facts.mcp) capabilities.add("mcp");
  if (facts.skills.some((skill) => skill.review)) capabilities.add("review-us-imex");
  if (facts.modelCount > 0 || facts.ollamaLayout) capabilities.add("modelo-ia");
  if (facts.domainRoot) capabilities.add("dominio");
  if (facts.mcpServers.some((name) => name.toLowerCase() === "devops-imex")) capabilities.add("devops-imex");

  const angular = capabilities.has("angular");
  const nest = capabilities.has("nestjs");
  const react = capabilities.has("react");
  let type: ResourceType | null = null;
  if (angular) type = "projeto-angular";
  else if (nest) type = "projeto-nestjs";
  else if (react) type = "projeto-react";
  else if (facts.hasDotnet) type = "projeto-dotnet";
  else if (facts.hasPython) type = "projeto-python";
  else if (capabilities.has("typescript") && (facts.hasPackageJson || facts.hasTsconfig)) type = "projeto-typescript";
  else if (facts.hasPackageJson) type = "projeto-node";
  else if (facts.hasGit) type = "repositorio-git";
  else if (facts.hasCursorDir || facts.skills.length > 0 || facts.hasAgentsMd) type = "agente";
  else if (facts.ollamaLayout || facts.modelCount > 0) type = "modelo-ia";
  else if (facts.hasDockerCompose) type = "docker-compose";
  else if (facts.packageBin) type = "ferramenta";
  else if (facts.hasArchitectureDocs) type = "documentacao-arquitetura";
  else if (facts.workspaces.length > 0) type = "code-workspace";
  else if (facts.hasVscode) type = "workspace-vscode";
  else if (facts.permissionDenied || facts.domainRoot || facts.symlink) type = "diretorio";

  const reviewSkill = facts.skills.some((skill) => skill.review);
  const devopsImex = facts.mcpServers.some((name) => name.toLowerCase() === "devops-imex");
  const observations: Observation[] = [];
  if (type !== null) {
    const metadata = metadataFrom(facts, indicators, [...capabilities].sort(), reviewSkill, devopsImex);
    observations.push(
      seal({
        name: facts.packageName ?? facts.pythonName ?? baseName(facts.relativePath),
        type,
        domain,
        relativePath: facts.relativePath,
        capabilities: [...capabilities].sort(),
        metadata,
        inodeKey: facts.inodeKey,
      }),
    );
  }
  for (const skill of facts.skills) {
    observations.push(
      seal({
        name: skill.name,
        type: "skill",
        domain: classifyDomain(skill.relativePath),
        relativePath: skill.relativePath,
        capabilities: skill.review ? ["skill", "review-us-imex"] : ["skill"],
        metadata: {
          ...emptyMetadata(),
          reviewSkill: skill.review,
          signals: ["skill"],
          indicators: ["SKILL.md"],
        },
        inodeKey: skill.inodeKey,
      }),
    );
  }
  if (facts.mcp) {
    observations.push(
      seal({
        name: "mcp.json",
        type: "configuracao-mcp",
        domain: classifyDomain(facts.mcp.relativePath),
        relativePath: facts.mcp.relativePath,
        capabilities: devopsImex ? ["mcp", "devops-imex"] : ["mcp"],
        metadata: {
          ...emptyMetadata(),
          mcpServers: [...facts.mcpServers].sort(),
          devopsImex,
          signals: ["mcp"],
          indicators: ["mcp.json"],
        },
        inodeKey: facts.mcp.inodeKey,
      }),
    );
  }
  for (const workspace of facts.workspaces) {
    observations.push(
      seal({
        name: workspace.name,
        type: "code-workspace",
        domain: classifyDomain(workspace.relativePath),
        relativePath: workspace.relativePath,
        capabilities: ["code-workspace"],
        metadata: { ...emptyMetadata(), signals: ["code-workspace"], indicators: [workspace.name] },
        inodeKey: workspace.inodeKey,
      }),
    );
  }
  if (facts.agentsMd && facts.hasAgentsMd) {
    observations.push(
      seal({
        name: "AGENTS.md",
        type: "agents-md",
        domain: classifyDomain(facts.agentsMd.relativePath),
        relativePath: facts.agentsMd.relativePath,
        capabilities: ["agents-md"],
        metadata: { ...emptyMetadata(), signals: ["agents-md"], indicators: ["AGENTS.md"] },
        inodeKey: facts.agentsMd.inodeKey,
      }),
    );
  }
  return observations;
}

export function reconcile(
  existing: CatalogResource[],
  observations: Observation[],
  now: string,
  createId: () => string = () => `res_${randomUUID()}`,
): ReconcilePlan {
  const prepared = dedupeObservations(observations);
  const byInode = new Map<string, CatalogResource[]>();
  for (const resource of existing) {
    if (resource.inodeKey === null) {
      continue;
    }
    const list = byInode.get(resource.inodeKey) ?? [];
    list.push(resource);
    byInode.set(resource.inodeKey, list);
  }
  const claimed = new Set<string>();
  const updates: ResourceUpdate[] = [];
  const inserts: ResourceInsert[] = [];
  const ambiguousIds = new Set<string>();

  for (const observation of prepared) {
    const inodeMatches = observation.inodeKey === null ? [] : (byInode.get(observation.inodeKey) ?? []);
    if (inodeMatches.length > 1) {
      for (const match of inodeMatches) {
        ambiguousIds.add(match.id);
        claimed.add(match.id);
      }
      continue;
    }
    const chosen = inodeMatches[0] ?? matchByPath(existing, observation);
    if (chosen === undefined) {
      inserts.push({
        id: createId(),
        observation,
        discoveredAt: now,
        status: "disponivel",
      });
      continue;
    }
    if (claimed.has(chosen.id)) {
      ambiguousIds.add(chosen.id);
      continue;
    }
    claimed.add(chosen.id);
    const pathChanged = chosen.relativePath !== observation.relativePath;
    const contentChanged =
      chosen.fingerprint !== observation.fingerprint ||
      chosen.name !== observation.name ||
      chosen.type !== observation.type ||
      chosen.status !== "disponivel" ||
      pathChanged;
    updates.push({
      id: chosen.id,
      observation,
      discoveredAt: chosen.discoveredAt,
      updatedAt: contentChanged ? now : chosen.updatedAt,
      verifiedAt: now,
      renamed: baseName(chosen.relativePath) !== baseName(observation.relativePath),
      moved: parentPath(chosen.relativePath) !== parentPath(observation.relativePath),
      restored: chosen.status !== "disponivel",
    });
  }

  const unavailableIds = existing
    .filter((resource) => resource.status === "disponivel" && !claimed.has(resource.id) && !ambiguousIds.has(resource.id))
    .map((resource) => resource.id);

  return {
    updates,
    inserts,
    unavailableIds,
    ambiguousIds: [...ambiguousIds],
  };
}

export function isCacheStale(lastFullScanAt: string | null, nowMs: number, maxAgeMs = FULL_SCAN_MAX_AGE_MS): boolean {
  if (lastFullScanAt === null) {
    return true;
  }
  const scanned = Date.parse(lastFullScanAt);
  if (Number.isNaN(scanned)) {
    return true;
  }
  return nowMs - scanned > maxAgeMs;
}

export function createManualDebounce(waitMs: number): {
  event: (now: number) => void;
  due: (now: number) => boolean;
  take: () => void;
} {
  let pending = false;
  let last = 0;
  return {
    event(now: number) {
      pending = true;
      last = now;
    },
    due(now: number) {
      return pending && now - last >= waitMs;
    },
    take() {
      pending = false;
    },
  };
}

export function filterCatalog(
  resources: CatalogResource[],
  query: { domain: DiscoveryDomain | null; type: ResourceType | null; availability: "sim" | "nao" | "todos"; name: string | null; types: readonly ResourceType[] | null },
): CatalogResource[] {
  const needle = query.name?.trim().toLowerCase() ?? "";
  return resources.filter((resource) => {
    if (query.domain !== null && resource.domain !== query.domain) return false;
    if (query.type !== null && resource.type !== query.type) return false;
    if (query.types !== null && !(query.types as readonly string[]).includes(resource.type)) return false;
    if (query.availability === "sim" && resource.status !== "disponivel") return false;
    if (query.availability === "nao" && resource.status === "disponivel") return false;
    if (needle !== "" && !`${resource.name} ${resource.relativePath}`.toLowerCase().includes(needle)) return false;
    return true;
  });
}

export function diagnoseCursor(input: {
  resources: CatalogResource[];
  configuredWorkspace: string | null;
  configuredExists: boolean;
  cursorInstalled: boolean;
  cursorAuthenticated: boolean;
  skillOnCli: boolean;
  mcpOperational: string[];
}): CursorDiagnosis {
  const groups = new Map<string, { signals: Set<string>; authorized: boolean; domain: DiscoveryDomain; name: string; id: string }>();
  for (const resource of input.resources) {
    if (resource.status === "indisponivel") continue;
    const signals = cursorSignals(resource);
    if (signals.length === 0) continue;
    const relativePath = workspaceRelativePath(resource);
    const current = groups.get(relativePath);
    if (current === undefined) {
      groups.set(relativePath, {
        signals: new Set(signals),
        authorized: resource.authorized,
        domain: resource.domain,
        name: resource.name,
        id: resource.id,
      });
      continue;
    }
    for (const signal of signals) current.signals.add(signal);
    current.authorized = current.authorized || resource.authorized;
    if (resource.type !== "skill" && resource.type !== "configuracao-mcp" && resource.type !== "agents-md" && resource.type !== "code-workspace") {
      current.id = resource.id;
      current.name = resource.name;
      current.domain = resource.domain;
    }
  }
  const discovered = [...groups.entries()]
    .map(([relativePath, group]) => ({
      id: group.id,
      relativePath,
      name: group.name,
      domain: group.domain,
      signals: [...group.signals].sort(),
      authorized: group.authorized,
    }))
    .filter((candidate) => candidate.signals.some((signal) => signal !== "skill"))
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  const authorized = discovered.find((candidate) => candidate.authorized) ?? null;
  const mcpConfigurado = [
    ...new Set(
      input.resources
        .filter((resource) => resource.status !== "indisponivel" && resource.type === "configuracao-mcp")
        .flatMap((resource) => resource.metadata.mcpServers),
    ),
  ].sort();
  return {
    workspaceDescoberto: discovered,
    workspaceAutorizado: authorized,
    workspaceConfigurado: input.configuredWorkspace,
    workspaceConfiguradoExiste: input.configuredExists,
    cursorInstalado: input.cursorInstalled,
    cursorAutenticado: input.cursorAuthenticated,
    skillEncontrada: input.resources.some((resource) => resource.status !== "indisponivel" && (resource.metadata.reviewSkill || resource.capabilities.includes("review-us-imex"))),
    skillDisponivelNaCli: input.skillOnCli,
    mcpConfigurado,
    mcpOperacional: [...input.mcpOperational].sort(),
    selecaoNecessaria: discovered.length > 1 && authorized === null,
    descobertaNaoAutorizaExecucao: true,
  };
}

export function workspaceRelativePath(resource: CatalogResource): string {
  const markers = ["/.cursor/", "/.agents/", "/.claude/", "/.agent/", "/skills/"];
  for (const marker of markers) {
    const index = resource.relativePath.indexOf(marker);
    if (index >= 0) return resource.relativePath.slice(0, index);
  }
  if (resource.relativePath.endsWith("/.cursor")) return resource.relativePath.slice(0, -"/.cursor".length);
  if (resource.type === "code-workspace" || resource.type === "agents-md") return parentPath(resource.relativePath);
  if (resource.type === "configuracao-mcp") return parentPath(resource.relativePath);
  return resource.relativePath;
}

export function rootIdFor(realPath: string): string {
  return `root_${sha256(realPath).slice(0, 16)}`;
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function cursorSignals(resource: CatalogResource): string[] {
  const signals: string[] = [];
  if (resource.metadata.devopsImex || resource.capabilities.includes("devops-imex")) signals.push("devops-imex");
  if (resource.metadata.reviewSkill || resource.capabilities.includes("review-us-imex")) signals.push("review-us-imex");
  if (resource.type === "agents-md" || resource.capabilities.includes("agents-md") || resource.metadata.signals.includes("agents-md")) {
    signals.push("AGENTS.md");
  }
  if (resource.type === "code-workspace" || resource.capabilities.includes("code-workspace")) signals.push("code-workspace");
  if (resource.type === "workspace-cursor" || resource.capabilities.includes("workspace-cursor") || resource.type === "configuracao-mcp") {
    signals.push("cursor");
  }
  if (resource.type === "skill") signals.push("skill");
  if (signals.length === 0) return [];
  if (resource.domain !== "imex" && !signals.includes("devops-imex") && !signals.includes("review-us-imex")) {
    return signals.includes("cursor") || signals.includes("AGENTS.md") || signals.includes("code-workspace") || signals.includes("skill")
      ? signals
      : [];
  }
  return signals;
}

function matchByPath(existing: CatalogResource[], observation: Observation): CatalogResource | undefined {
  const samePath = existing.filter((resource) => resource.relativePath === observation.relativePath);
  if (samePath.length !== 1) return undefined;
  const candidate = samePath[0];
  if (candidate === undefined) return undefined;
  if (candidate.inodeKey !== null && observation.inodeKey !== null && candidate.inodeKey !== observation.inodeKey) {
    return undefined;
  }
  return candidate;
}

function dedupeObservations(observations: Observation[]): Observation[] {
  const byInode = new Map<string, Observation>();
  const withoutInode: Observation[] = [];
  for (const observation of observations) {
    if (observation.inodeKey === null) {
      withoutInode.push(observation);
      continue;
    }
    const current = byInode.get(observation.inodeKey);
    if (current === undefined || preferObservation(observation, current)) {
      byInode.set(observation.inodeKey, observation);
    }
  }
  const byPath = new Map<string, Observation>();
  for (const observation of [...byInode.values(), ...withoutInode]) {
    if (!byPath.has(observation.relativePath)) {
      byPath.set(observation.relativePath, observation);
    }
  }
  return [...byPath.values()];
}

function preferObservation(next: Observation, current: Observation): boolean {
  if (current.metadata.symlink && !next.metadata.symlink) return true;
  return next.relativePath.length < current.relativePath.length;
}

function metadataFrom(
  facts: DirectoryFacts,
  indicators: string[],
  signals: string[],
  reviewSkill: boolean,
  devopsImex: boolean,
): ResourceMetadata {
  return {
    ...emptyMetadata(),
    gitOrigin: facts.gitOrigin,
    gitHead: facts.gitHead,
    packageName: facts.packageName ?? facts.pythonName,
    indicators,
    mcpServers: [...facts.mcpServers].sort(),
    devopsImex,
    reviewSkill,
    envPresent: facts.envPresent,
    permissionDenied: facts.permissionDenied,
    symlink: facts.symlink,
    symlinkOutside: facts.symlinkOutside,
    symlinkTarget: facts.symlinkTarget,
    modelFormats: [...facts.modelFormats].sort(),
    modelCount: facts.modelCount,
    signals,
  };
}

function seal(input: Omit<Observation, "fingerprint">): Observation {
  const metadata = normalizeMetadata(input.metadata);
  const capabilities = [...new Set(input.capabilities)].sort();
  const fingerprint = sha256(
    JSON.stringify({
      type: input.type,
      capabilities,
      gitOrigin: metadata.gitOrigin,
      gitHead: metadata.gitHead,
      packageName: metadata.packageName,
      mcpServers: metadata.mcpServers,
      indicators: metadata.indicators,
      reviewSkill: metadata.reviewSkill,
      devopsImex: metadata.devopsImex,
      modelCount: metadata.modelCount,
      modelFormats: metadata.modelFormats,
      permissionDenied: metadata.permissionDenied,
      envPresent: metadata.envPresent,
    }),
  );
  return { ...input, capabilities, metadata, fingerprint };
}

function normalizeMetadata(metadata: ResourceMetadata): ResourceMetadata {
  return {
    ...metadata,
    gitOrigin: metadata.gitOrigin === null ? null : redactUrl(metadata.gitOrigin),
    indicators: [...metadata.indicators].sort(),
    mcpServers: [...metadata.mcpServers].sort(),
    modelFormats: [...metadata.modelFormats].sort(),
    signals: [...metadata.signals].sort(),
    ambiguousCandidates: [...metadata.ambiguousCandidates].sort(),
  };
}

function baseName(relativePath: string): string {
  if (relativePath === "") return "";
  const parts = relativePath.split("/");
  return parts[parts.length - 1] ?? relativePath;
}

function parentPath(relativePath: string): string {
  const parts = relativePath.split("/");
  parts.pop();
  return parts.join("/");
}
