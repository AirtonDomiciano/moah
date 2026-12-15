import fs from "node:fs";
import path from "node:path";
import { AppError } from "../../domain/errors.js";
import {
  WALK_CONCURRENCY,
  classifyDomain,
  directorySignature,
  gitHeadLabel,
  gitOriginFromConfig,
  interpretFacts,
  isCodeWorkspaceFile,
  isDomainRoot,
  isDotnetProjectFile,
  isEnvFile,
  isIgnoredDirectoryName,
  isModelFile,
  isPersistencePath,
  mcpServerNames,
  type DirectoryFacts,
  type FileFact,
  type Observation,
  type SkillFact,
} from "../../domain/discovery.js";
import { pathIsInside } from "../storage/volume.js";

const READ_LIMIT = 65_536;
const INDICATOR_FILES = [
  "package.json",
  "pyproject.toml",
  "tsconfig.json",
  "angular.json",
  "nest-cli.json",
  "requirements.txt",
  "setup.py",
  "Pipfile",
  "AGENTS.md",
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml",
];

export interface WalkCacheEntry {
  relativePath: string;
  signature: string;
  observations: Observation[];
}

export interface WalkResult {
  observations: Observation[];
  cache: WalkCacheEntry[];
  directoriesVisited: number;
  permissionErrors: number;
  symlinkSkips: number;
}

export async function walkTree(options: {
  root: string;
  mode: "completo" | "incremental";
  cache: WalkCacheEntry[];
}): Promise<WalkResult> {
  let rootReal: string;
  try {
    rootReal = await fs.promises.realpath(options.root);
  } catch {
    throw new AppError("A raiz da descoberta não existe.", "not_found");
  }
  const rootStat = await fs.promises.stat(rootReal);
  if (!rootStat.isDirectory()) {
    throw new AppError("A raiz da descoberta não é um diretório.", "validation");
  }
  const state: WalkState = {
    rootReal,
    mode: options.mode,
    cache: new Map(options.cache.map((entry) => [entry.relativePath, entry])),
    observations: [],
    nextCache: [],
    visited: new Set(),
    directoriesVisited: 0,
    permissionErrors: 0,
    symlinkSkips: 0,
  };
  const queue: Array<{ absolute: string; relative: string }> = [{ absolute: rootReal, relative: "" }];
  while (queue.length > 0) {
    const wave = queue.splice(0, WALK_CONCURRENCY);
    const children = await Promise.all(wave.map((entry) => inspect(state, entry.absolute, entry.relative)));
    for (const child of children) {
      queue.push(...child);
    }
  }
  return {
    observations: state.observations,
    cache: state.nextCache,
    directoriesVisited: state.directoriesVisited,
    permissionErrors: state.permissionErrors,
    symlinkSkips: state.symlinkSkips,
  };
}

interface WalkState {
  rootReal: string;
  mode: "completo" | "incremental";
  cache: Map<string, WalkCacheEntry>;
  observations: Observation[];
  nextCache: WalkCacheEntry[];
  visited: Set<string>;
  directoriesVisited: number;
  permissionErrors: number;
  symlinkSkips: number;
}

async function inspect(state: WalkState, absolute: string, relative: string): Promise<Array<{ absolute: string; relative: string }>> {
  if (isPersistencePath(relative)) {
    return [];
  }
  let listed: fs.Stats;
  try {
    listed = await fs.promises.lstat(absolute);
  } catch (error) {
    noteAccessError(state, error);
    return [];
  }
  if (listed.isSymbolicLink()) {
    await recordSymlink(state, absolute, relative);
    return [];
  }
  if (!listed.isDirectory()) {
    return [];
  }
  const inodeKey = `${listed.dev}:${listed.ino}`;
  if (state.visited.has(inodeKey)) {
    return [];
  }
  state.visited.add(inodeKey);
  state.directoriesVisited += 1;
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(absolute, { withFileTypes: true });
  } catch (error) {
    if (isPermission(error)) {
      state.permissionErrors += 1;
      publish(state, relative, await factsForDenied(relative, inodeKey), "");
    }
    return [];
  }
  const names = entries.map((entry) => entry.name);
  const indicatorMtimes: Array<{ name: string; mtimeMs: number }> = [];
  for (const name of INDICATOR_FILES) {
    if (!names.includes(name)) continue;
    try {
      const stat = await fs.promises.stat(path.join(absolute, name));
      indicatorMtimes.push({ name, mtimeMs: stat.mtimeMs });
    } catch {
      // O nome existia na listagem e sumiu, ou não pôde ser lido. A assinatura segue sem ele.
    }
  }
  const signature = directorySignature({
    inodeKey,
    mtimeMs: listed.mtimeMs,
    names,
    indicatorMtimes,
  });
  const cached = state.cache.get(relative);
  if (state.mode === "incremental" && cached?.signature === signature) {
    state.observations.push(...cached.observations);
    state.nextCache.push(cached);
    return childDirectories(state, absolute, relative, entries);
  }
  const facts = await collectFacts(absolute, relative, inodeKey, names, entries);
  publish(state, relative, facts, signature);
  return childDirectories(state, absolute, relative, entries);
}

function publish(state: WalkState, relative: string, facts: DirectoryFacts, signature: string): void {
  const observations = interpretFacts(facts);
  state.observations.push(...observations);
  if (observations.length > 0 || facts.permissionDenied) {
    state.nextCache.push({ relativePath: relative, signature, observations });
  }
}

async function factsForDenied(relative: string, inodeKey: string): Promise<DirectoryFacts> {
  return emptyFacts(relative, inodeKey, { permissionDenied: true, domainRoot: isDomainRoot(relative) });
}

async function recordSymlink(state: WalkState, absolute: string, relative: string): Promise<void> {
  let target = "";
  try {
    target = await fs.promises.realpath(absolute);
  } catch {
    state.symlinkSkips += 1;
    return;
  }
  const inside = pathIsInside(state.rootReal, target);
  if (!inside) {
    state.symlinkSkips += 1;
  }
  let inodeKey: string | null = null;
  try {
    const stat = await fs.promises.lstat(absolute);
    inodeKey = `${stat.dev}:${stat.ino}`;
  } catch {
    inodeKey = null;
  }
  const relativeTarget = inside ? path.relative(state.rootReal, target).split(path.sep).join("/") : null;
  publish(
    state,
    relative,
    emptyFacts(relative, inodeKey, {
      symlink: true,
      symlinkOutside: !inside,
      symlinkTarget: relativeTarget,
      domainRoot: false,
    }),
    `symlink:${inodeKey ?? relative}`,
  );
}

function childDirectories(
  state: WalkState,
  absolute: string,
  relative: string,
  entries: fs.Dirent[],
): Array<{ absolute: string; relative: string }> {
  const names = new Set(entries.map((entry) => entry.name));
  const skipBlobs = names.has("blobs") && (names.has("manifests") || relative.split("/").includes("ollama") || relative.endsWith("/models") || relative === "models");
  const children: Array<{ absolute: string; relative: string }> = [];
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    if (isIgnoredDirectoryName(entry.name)) continue;
    if (skipBlobs && entry.name === "blobs") continue;
    const nextRelative = relative === "" ? entry.name : `${relative}/${entry.name}`;
    if (isPersistencePath(nextRelative)) continue;
    const nextAbsolute = path.join(absolute, entry.name);
    if (!pathIsInside(state.rootReal, nextAbsolute) && !entry.isSymbolicLink()) continue;
    children.push({ absolute: nextAbsolute, relative: nextRelative });
  }
  return children;
}

async function collectFacts(
  absolute: string,
  relative: string,
  inodeKey: string,
  names: string[],
  entries: fs.Dirent[],
): Promise<DirectoryFacts> {
  const indicators: string[] = [];
  const has = (name: string): boolean => names.includes(name);
  if (has("package.json")) indicators.push("package.json");
  if (has("tsconfig.json")) indicators.push("tsconfig.json");
  if (has("angular.json")) indicators.push("angular.json");
  if (has("nest-cli.json")) indicators.push("nest-cli.json");
  if (has("pyproject.toml") || has("requirements.txt") || has("setup.py") || has("Pipfile")) indicators.push("python");
  if (names.some(isDotnetProjectFile)) indicators.push("dotnet");
  if (has("AGENTS.md")) indicators.push("AGENTS.md");
  if (names.some((name) => name === "docker-compose.yml" || name === "docker-compose.yaml" || name === "compose.yml" || name === "compose.yaml")) {
    indicators.push("docker-compose");
  }
  const packageInfo = has("package.json") ? await readPackage(path.join(absolute, "package.json")) : null;
  const pythonName = has("pyproject.toml") ? await readPythonName(path.join(absolute, "pyproject.toml")) : null;
  const git = await readGit(absolute, entries);
  if (git.hasGit) indicators.push(".git");
  const mcp = await readMcp(absolute, relative);
  const skills = await readSkills(absolute, relative);
  const workspaces = await fileFacts(absolute, relative, names.filter(isCodeWorkspaceFile));
  const modelFormats = [...new Set(names.filter(isModelFile).map((name) => path.extname(name).toLowerCase()))].sort();
  const modelCount = names.filter(isModelFile).length;
  const ollamaLayout = names.includes("blobs") && names.includes("manifests");
  let agentsMd: FileFact | null = null;
  if (has("AGENTS.md")) {
    agentsMd = { name: "AGENTS.md", relativePath: joinRel(relative, "AGENTS.md"), inodeKey: await inodeOf(path.join(absolute, "AGENTS.md")) };
  }
  const hasArchitectureDocs = await isDir(path.join(absolute, "docs", "arquitetura")) || (await isDir(path.join(absolute, "docs", "architecture")));
  if (hasArchitectureDocs) indicators.push("docs/arquitetura");
  return {
    ...emptyFacts(relative, inodeKey, { domainRoot: isDomainRoot(relative) && classifyDomain(relative) !== "nao-classificado" }),
    hasPackageJson: packageInfo !== null || has("package.json"),
    packageName: packageInfo?.name ?? null,
    packageDependencies: packageInfo?.dependencies ?? [],
    packageBin: packageInfo?.bin ?? false,
    pythonName,
    hasPython: has("pyproject.toml") || has("requirements.txt") || has("setup.py") || has("Pipfile"),
    hasGit: git.hasGit,
    gitOrigin: git.origin,
    gitHead: git.head,
    hasTsconfig: has("tsconfig.json"),
    hasAngular: has("angular.json"),
    hasNest: has("nest-cli.json"),
    hasDotnet: names.some(isDotnetProjectFile),
    hasDockerCompose: indicators.includes("docker-compose"),
    hasArchitectureDocs,
    hasVscode: names.includes(".vscode"),
    hasCursorDir: names.includes(".cursor"),
    hasAgentsMd: has("AGENTS.md"),
    envPresent: names.some(isEnvFile),
    modelFormats,
    modelCount,
    ollamaLayout,
    mcpServers: mcp?.servers ?? [],
    mcp: mcp?.file ?? null,
    skills,
    workspaces,
    agentsMd,
    indicators,
  };
}

async function readPackage(file: string): Promise<{ name: string | null; dependencies: string[]; bin: boolean } | null> {
  const text = await readText(file, READ_LIMIT);
  if (text === null) return { name: null, dependencies: [], bin: false };
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { name: null, dependencies: [], bin: false };
    }
    const record = parsed as Record<string, unknown>;
    const bags = [record.dependencies, record.devDependencies, record.peerDependencies];
    const present = new Set<string>();
    for (const bag of bags) {
      if (typeof bag !== "object" || bag === null || Array.isArray(bag)) continue;
      for (const name of ["react", "@angular/core", "@nestjs/core", "typescript"]) {
        if (name in bag) present.add(name);
      }
    }
    const bin = typeof record.bin === "string" || (typeof record.bin === "object" && record.bin !== null && !Array.isArray(record.bin));
    return { name: safeLabel(record.name), dependencies: [...present], bin };
  } catch {
    return { name: null, dependencies: [], bin: false };
  }
}

async function readPythonName(file: string): Promise<string | null> {
  const text = await readText(file, 8_192);
  if (text === null) return null;
  const match = /^\s*name\s*=\s*["']([^"']{1,200})["']/m.exec(text);
  return match?.[1] ? safeLabel(match[1]) : null;
}

async function readGit(
  absolute: string,
  entries: fs.Dirent[],
): Promise<{ hasGit: boolean; origin: string | null; head: string | null }> {
  const gitEntry = entries.find((entry) => entry.name === ".git");
  if (gitEntry === undefined) return { hasGit: false, origin: null, head: null };
  if (gitEntry.isFile()) return { hasGit: true, origin: null, head: null };
  if (!gitEntry.isDirectory()) return { hasGit: true, origin: null, head: null };
  const gitDir = path.join(absolute, ".git");
  const headText = await readText(path.join(gitDir, "HEAD"), 512);
  const configText = await readText(path.join(gitDir, "config"), READ_LIMIT);
  let refBody: string | null = null;
  const refLine = headText?.split(/\r?\n/)[0]?.trim() ?? "";
  if (refLine.startsWith("ref:")) {
    const ref = refLine.slice(4).trim();
    if (!ref.includes("..") && !path.isAbsolute(ref)) {
      const target = path.resolve(gitDir, ref);
      if (pathIsInside(gitDir, target)) {
        refBody = await readText(target, 128);
      }
    }
  }
  return {
    hasGit: true,
    origin: configText === null ? null : gitOriginFromConfig(configText),
    head: headText === null ? null : gitHeadLabel(headText, refBody),
  };
}

async function readMcp(absolute: string, relative: string): Promise<{ servers: string[]; file: FileFact } | null> {
  const file = path.join(absolute, ".cursor", "mcp.json");
  const text = await readText(file, READ_LIMIT);
  if (text === null) return null;
  let servers: string[] = [];
  try {
    servers = mcpServerNames(JSON.parse(text) as unknown);
  } catch {
    servers = [];
  }
  return {
    servers,
    file: {
      name: "mcp.json",
      relativePath: joinRel(relative, ".cursor/mcp.json"),
      inodeKey: await inodeOf(file),
    },
  };
}

async function readSkills(absolute: string, relative: string): Promise<SkillFact[]> {
  const roots = [path.join(absolute, ".cursor", "skills"), path.join(absolute, "skills")];
  const skills: SkillFact[] = [];
  for (const root of roots) {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || skills.length >= 100) continue;
      const skillFile = path.join(root, entry.name, "SKILL.md");
      try {
        const stat = await fs.promises.stat(skillFile);
        if (!stat.isFile()) continue;
      } catch {
        continue;
      }
      const folder = path.join(root, entry.name);
      const nested = path.relative(absolute, folder).split(path.sep).join("/");
      skills.push({
        name: entry.name,
        relativePath: joinRel(relative, nested),
        inodeKey: await inodeOf(folder),
        review: entry.name === "review-us-imex",
      });
    }
  }
  return skills;
}

async function fileFacts(absolute: string, relative: string, names: string[]): Promise<FileFact[]> {
  const facts: FileFact[] = [];
  for (const name of names.slice(0, 40)) {
    facts.push({
      name,
      relativePath: joinRel(relative, name),
      inodeKey: await inodeOf(path.join(absolute, name)),
    });
  }
  return facts;
}

async function inodeOf(file: string): Promise<string | null> {
  try {
    const stat = await fs.promises.lstat(file);
    return `${stat.dev}:${stat.ino}`;
  } catch {
    return null;
  }
}

async function isDir(file: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(file)).isDirectory();
  } catch {
    return false;
  }
}

async function readText(file: string, max: number): Promise<string | null> {
  try {
    const stat = await fs.promises.stat(file);
    if (!stat.isFile() || stat.size > max) return null;
    return await fs.promises.readFile(file, "utf8");
  } catch {
    return null;
  }
}

function emptyFacts(
  relativePath: string,
  inodeKey: string | null,
  patch: Partial<Pick<DirectoryFacts, "permissionDenied" | "domainRoot" | "symlink" | "symlinkOutside" | "symlinkTarget">>,
): DirectoryFacts {
  return {
    relativePath,
    inodeKey,
    symlink: patch.symlink ?? false,
    symlinkOutside: patch.symlinkOutside ?? false,
    symlinkTarget: patch.symlinkTarget ?? null,
    permissionDenied: patch.permissionDenied ?? false,
    hasPackageJson: false,
    packageName: null,
    packageDependencies: [],
    packageBin: false,
    pythonName: null,
    hasPython: false,
    hasGit: false,
    gitOrigin: null,
    gitHead: null,
    hasTsconfig: false,
    hasAngular: false,
    hasNest: false,
    hasDotnet: false,
    hasDockerCompose: false,
    hasArchitectureDocs: false,
    hasVscode: false,
    hasCursorDir: false,
    hasAgentsMd: false,
    envPresent: false,
    modelFormats: [],
    modelCount: 0,
    ollamaLayout: false,
    domainRoot: patch.domainRoot ?? false,
    mcpServers: [],
    mcp: null,
    skills: [],
    workspaces: [],
    agentsMd: null,
    indicators: [],
  };
}

function safeLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > 200) return null;
  if (/token|password|secret|bearer|api[_-]?key/i.test(trimmed)) return null;
  return trimmed;
}

function joinRel(parent: string, name: string): string {
  return parent === "" ? name : `${parent}/${name}`;
}

function noteAccessError(state: WalkState, error: unknown): void {
  if (isPermission(error)) state.permissionErrors += 1;
}

function isPermission(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error.code === "EACCES" || error.code === "EPERM");
}
