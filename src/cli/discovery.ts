import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { randomUUID } from "node:crypto";
import {
  AGENT_TYPES,
  PROJECT_TYPES,
  SSD_DATA_DIR,
  WATCH_DEBOUNCE_MS,
  WATCH_RECONCILE_MS,
  createManualDebounce,
  filterCatalog,
  isCacheStale,
  isDiscoveryDomain,
  isResourceType,
  type CatalogResource,
  type CursorDiagnosis,
  type DiscoveryDomain,
  type ResourceType,
} from "../domain/discovery.js";
import { AppError } from "../domain/errors.js";
import { resolveReviewSettings, type AppConfig } from "../infrastructure/config.js";
import { catalogOverview, diagnoseCatalog, scanDiscovery } from "../infrastructure/discovery/run.js";
import { findCatalogFile, inventoryDir, legacyDatabaseFile, readMounts, resolveScanRoot } from "../infrastructure/discovery/locations.js";
import { prepareSqliteSnapshot } from "../infrastructure/discovery/snapshot.js";
import { authorizeResource, integrityOf, setOverride, withCatalog } from "../infrastructure/discovery/store.js";
import { startDiscoveryWatch } from "../infrastructure/discovery/watch.js";
import { inspectCursorReview } from "../infrastructure/review/cursor-review.js";
import { one, rejectUnknown, type ParsedArgs } from "./parse-args.js";
import { printJson } from "./present.js";

export async function handleDiscovery(
  parsed: ParsedArgs,
  context: { configDir: string; config: AppConfig; now: () => Date },
): Promise<boolean> {
  const command = parsed.positionals[0];
  if (command === "discovery") {
    await handleDiscoveryCommand(parsed, context);
    return true;
  }
  if (command === "agentes") {
    await handleAgents(parsed, context);
    return true;
  }
  if (command === "projetos") {
    await handleProjects(parsed);
    return true;
  }
  if (command === "dados") {
    await handleData(parsed, context);
    return true;
  }
  return false;
}

export function readCatalogDiagnosis(
  env: NodeJS.ProcessEnv,
  input: {
    configuredWorkspace: string | null;
    configuredExists: boolean;
    cursorInstalled: boolean;
    cursorAuthenticated: boolean;
    skillOnCli: boolean;
    mcpOperational: string[];
  },
): CursorDiagnosis | null {
  try {
    const located = findCatalogFile(env, readMounts());
    if (located.missing) return null;
    return diagnoseCatalog(located.file, input);
  } catch {
    return null;
  }
}

async function handleDiscoveryCommand(
  parsed: ParsedArgs,
  context: { configDir: string; config: AppConfig; now: () => Date },
): Promise<void> {
  const action = parsed.positionals[1];
  if (action === "scan" || action === "refresh") {
    rejectUnknown(parsed.options, ["raiz"]);
    const summary = await scanDiscovery({
      catalogFile: catalogFile(true),
      root: resolveScanRoot(one(parsed.options, "raiz"), readMounts()),
      mode: action === "scan" ? "completo" : "incremental",
      now: context.now(),
    });
    emit(parsed.json, publicSummary(summary), () => renderSummary(summary));
    return;
  }
  if (action === "status" || action === "list") {
    const listing = action === "list";
    rejectUnknown(parsed.options, listing ? ["raiz", "dominio", "tipo", "disponivel", "nome"] : ["raiz"]);
    const view = overview(one(parsed.options, "raiz"));
    if (listing) {
      const resources = filterCatalog(view.resources, filters(parsed));
      emit(parsed.json, { total: resources.length, recursos: resources.map((resource) => publicResource(resource, view.root)) }, () => renderResources(resources, view.root));
      return;
    }
    emit(parsed.json, statusBody(view), () => renderStatus(view));
    return;
  }
  if (action === "doctor") {
    rejectUnknown(parsed.options, ["raiz"]);
    const body = await doctor(context, one(parsed.options, "raiz"), false);
    emit(parsed.json, body, () => renderDoctor(body));
    return;
  }
  if (action === "watch") {
    rejectUnknown(parsed.options, ["raiz"]);
    await watch(one(parsed.options, "raiz"), context.now);
    return;
  }
  if (action === "classificar") {
    rejectUnknown(parsed.options, ["id", "dominio", "raiz"]);
    const id = required(parsed, "id");
    const domain = requiredDomain(one(parsed.options, "dominio"));
    const located = openableCatalog();
    const updated = withCatalog(located.file, (db) => setOverride(db, id, { domain, authorized: null }, context.now().toISOString()));
    emit(parsed.json, publicResource(updated, null), () => `Domínio manual de ${updated.id}: ${updated.domain}\n`);
    return;
  }
  throw new AppError("Uso: moah discovery scan|status|list|refresh|watch|doctor|classificar.", "validation");
}

async function handleAgents(
  parsed: ParsedArgs,
  context: { configDir: string; config: AppConfig; now: () => Date },
): Promise<void> {
  const action = parsed.positionals[1];
  if (action === "descobrir") {
    rejectUnknown(parsed.options, ["raiz"]);
    const summary = await scanDiscovery({
      catalogFile: catalogFile(true),
      root: resolveScanRoot(one(parsed.options, "raiz"), readMounts()),
      mode: "completo",
      now: context.now(),
    });
    const agents = filterCatalog(summary.resources, { domain: null, type: null, availability: "sim", name: null, types: AGENT_TYPES });
    emit(parsed.json, { total: agents.length, recursos: agents.map((resource) => publicResource(resource, summary.root)) }, () => renderResources(agents, summary.root));
    return;
  }
  if (action === "listar") {
    rejectUnknown(parsed.options, ["raiz", "dominio", "disponivel"]);
    const view = overview(one(parsed.options, "raiz"));
    const agents = filterCatalog(view.resources, { ...filters(parsed), type: null, name: null, types: AGENT_TYPES });
    emit(parsed.json, { total: agents.length, recursos: agents.map((resource) => publicResource(resource, view.root)) }, () => renderResources(agents, view.root));
    return;
  }
  if (action === "diagnostico") {
    rejectUnknown(parsed.options, ["raiz"]);
    const body = await doctor(context, one(parsed.options, "raiz"), true);
    emit(parsed.json, body, () => renderDoctor(body));
    if (body.cursor.selecaoNecessaria && process.stdin.isTTY) {
      await promptSelection(body, context);
    }
    return;
  }
  if (action === "selecionar") {
    rejectUnknown(parsed.options, ["id", "aplicar", "raiz"]);
    const id = required(parsed, "id");
    const located = openableCatalog();
    const updated = withCatalog(located.file, (db) => authorizeResource(db, id, context.now().toISOString()));
    const root = resolveScanRoot(one(parsed.options, "raiz"), readMounts());
    let applied: string | null = null;
    if (one(parsed.options, "aplicar") === "sim") {
      const diagnosis = diagnoseCatalog(located.file, emptyProbe(context));
      const chosen = diagnosis.workspaceAutorizado;
      applied = path.join(root, chosen?.relativePath ?? updated.relativePath);
      writeWorkspace(context.configDir, applied);
    }
    emit(
      parsed.json,
      { id: updated.id, autorizado: updated.authorized, workspaceAplicado: applied, descobertaNaoAutorizaExecucao: true },
      () =>
        applied === null
          ? `Workspace autorizado no catálogo: ${updated.id}. A configuração do review não foi alterada.\n`
          : `Workspace autorizado e gravado em review.workspace: ${applied}\n`,
    );
    return;
  }
  throw new AppError("Uso: moah agentes descobrir|listar|diagnostico|selecionar.", "validation");
}

async function handleProjects(parsed: ParsedArgs): Promise<void> {
  const action = parsed.positionals[1];
  if (action !== "listar" && action !== "buscar") {
    throw new AppError("Uso: moah projetos listar|buscar.", "validation");
  }
  rejectUnknown(parsed.options, ["raiz", "dominio", "tipo", "disponivel", "nome"]);
  if (action === "buscar" && one(parsed.options, "nome") === null) {
    throw new AppError("Informe --nome para buscar projetos.", "validation");
  }
  const view = overview(one(parsed.options, "raiz"));
  const query = filters(parsed);
  const resources = filterCatalog(view.resources, {
    ...query,
    types: query.type === null ? PROJECT_TYPES : null,
  });
  emit(parsed.json, { total: resources.length, recursos: resources.map((resource) => publicResource(resource, view.root)) }, () => renderResources(resources, view.root));
}

async function handleData(parsed: ParsedArgs, context: { now: () => Date }): Promise<void> {
  const action = parsed.positionals[1];
  if (action === "estado") {
    rejectUnknown(parsed.options, []);
    const mounts = readMounts();
    const mounted = mounts.some((entry) => entry.mount === "/media/projetos");
    const legacy = legacyDatabaseFile(process.env);
    const destination = path.join(SSD_DATA_DIR, "moah.sqlite");
    emit(parsed.json, {
      ssdMontado: mounted,
      legado: legacy,
      legadoExiste: fs.existsSync(legacy),
      copia: destination,
      copiaExiste: fs.existsSync(destination),
      credenciaisCopiadas: false,
      catalogo: mounted ? path.join(SSD_DATA_DIR, "catalog.sqlite") : null,
    }, () =>
      [
        `ssd ${mounted ? "montado" : "ausente"}`,
        `legado ${legacy}`,
        `copia ${fs.existsSync(destination) ? destination : "ausente"}`,
        "credenciais copiadas nao",
        "",
      ].join("\n"),
    );
    if (!mounted) {
      throw new AppError("O SSD não está montado. Nenhum banco novo foi criado.", "unavailable");
    }
    return;
  }
  if (action === "preparar") {
    rejectUnknown(parsed.options, ["confirmar"]);
    if (one(parsed.options, "confirmar") !== "sim") {
      throw new AppError("A preparação exige --confirmar sim. A origem não é apagada e credenciais não são copiadas.", "validation");
    }
    const report = await prepareSqliteSnapshot({
      sourceFile: legacyDatabaseFile(process.env),
      destinationDir: SSD_DATA_DIR,
      mounts: readMounts(),
      enforceSsd: true,
      now: context.now().toISOString(),
    });
    emit(parsed.json, report, () =>
      `Cópia consistente em ${report.destino}. Origem preservada. Credenciais não copiadas. Backup: ${report.backup}\n`,
    );
    return;
  }
  throw new AppError("Uso: moah dados estado|preparar.", "validation");
}

async function doctor(
  context: { configDir: string; config: AppConfig; now: () => Date },
  requestedRoot: string | null,
  promptReady: boolean,
): Promise<DoctorBody> {
  const mounts = readMounts();
  const mounted = mounts.some((entry) => entry.mount === "/media/projetos");
  const root = resolveScanRoot(requestedRoot, mounts);
  const located = findCatalogFile(process.env, mounts);
  const legacy = legacyDatabaseFile(process.env);
  const snapshot = path.join(SSD_DATA_DIR, "moah.sqlite");
  if (located.missing) {
    return {
      ssdMontado: mounted,
      raiz: root,
      catalogo: located.file,
      inventario: inventoryDir(located.dataDir),
      integridade: null,
      cacheDesatualizado: true,
      ultimoScan: null,
      recursos: 0,
      indisponiveis: 0,
      migracao: migration(legacy, snapshot),
      cursor: emptyDiagnosis(context),
      descobertaNaoAutorizaExecucao: true,
      promptReady,
    };
  }
  const view = catalogOverview(located.file, await real(root));
  const integrity = withCatalog(located.file, (db) => integrityOf(db));
  const cursor = await probeCursor(context, located.file);
  return {
    ssdMontado: mounted,
    raiz: root,
    catalogo: located.file,
    inventario: inventoryDir(located.dataDir),
    integridade: integrity,
    cacheDesatualizado: isCacheStale(view.lastFull?.finishedAt ?? null, context.now().getTime()),
    ultimoScan: view.lastRun,
    recursos: view.resources.length,
    indisponiveis: view.resources.filter((resource) => resource.status === "indisponivel").length,
    migracao: migration(legacy, snapshot),
    cursor,
    descobertaNaoAutorizaExecucao: true,
    promptReady,
  };
}

async function watch(requestedRoot: string | null, now: () => Date): Promise<void> {
  const root = resolveScanRoot(requestedRoot, readMounts());
  const file = catalogFile(true);
  process.stdout.write(`Observando ${root}. A reconciliação completa ocorre a cada 15 min. Ctrl+C encerra.\n`);
  await scanDiscovery({ catalogFile: file, root, mode: "completo", now: now() });
  const debounce = createManualDebounce(WATCH_DEBOUNCE_MS);
  const watcher = startDiscoveryWatch(root, () => debounce.event(Date.now()));
  let lastFull = Date.now();
  let running = false;
  const timer = setInterval(() => {
    void refresh();
  }, 250);
  const stop = new Promise<void>((resolve) => {
    process.once("SIGINT", () => resolve());
  });
  await stop;
  clearInterval(timer);
  watcher.stop();
  process.stdout.write("Observação encerrada.\n");

  async function refresh(): Promise<void> {
    if (running) return;
    const clock = Date.now();
    const full = clock - lastFull >= WATCH_RECONCILE_MS;
    if (!full && !debounce.due(clock)) return;
    running = true;
    try {
      if (!full) debounce.take();
      await scanDiscovery({ catalogFile: file, root, mode: full ? "completo" : "incremental", now: now() });
      if (full) lastFull = Date.now();
    } finally {
      running = false;
    }
  }
}

async function promptSelection(body: DoctorBody, context: { configDir: string; config: AppConfig; now: () => Date }): Promise<void> {
  const input = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await new Promise<string>((resolve) => {
      input.question("Há mais de um workspace. Informe o id para autorizar, ou Enter para deixar pendente: ", resolve);
    })).trim();
    if (answer === "") return;
    const known = body.cursor.workspaceDescoberto.some((candidate) => candidate.id === answer);
    if (!known) {
      throw new AppError("O id informado não está entre os workspaces descobertos.", "validation");
    }
    withCatalog(catalogFile(false), (db) => authorizeResource(db, answer, context.now().toISOString()));
    process.stdout.write(`Autorizado no catálogo: ${answer}. Use --aplicar sim em agentes selecionar para gravar review.workspace.\n`);
  } finally {
    input.close();
  }
}

function overview(requestedRoot: string | null): { root: string; resources: CatalogResource[]; lastRun: ReturnType<typeof catalogOverview>["lastRun"]; lastFull: ReturnType<typeof catalogOverview>["lastFull"] } {
  const located = openableCatalog();
  const root = resolveScanRoot(requestedRoot, readMounts());
  const view = catalogOverview(located.file, fs.existsSync(root) ? fs.realpathSync(root) : root);
  return { root, resources: view.resources, lastRun: view.lastRun, lastFull: view.lastFull };
}

function catalogFile(create: boolean): string {
  const located = findCatalogFile(process.env, readMounts());
  if (located.missing && !create) {
    throw new AppError("O catálogo ainda não existe. Execute moah discovery scan.", "not_found");
  }
  return located.file;
}

function openableCatalog(): { file: string; dataDir: string } {
  const located = findCatalogFile(process.env, readMounts());
  if (located.missing) {
    throw new AppError("O catálogo ainda não existe. Execute moah discovery scan.", "not_found");
  }
  return located;
}

async function probeCursor(context: { config: AppConfig }, catalogFilePath: string): Promise<CursorDiagnosis> {
  const settings = resolveReviewSettings(context.config.review, process.env);
  const probed = await inspectCursorReview(settings, os.homedir());
  return diagnoseCatalog(catalogFilePath, {
    configuredWorkspace: settings.workspace,
    configuredExists: probed.workspaceExiste,
    cursorInstalled: probed.comandoDisponivel,
    cursorAuthenticated: probed.autenticado,
    skillOnCli: probed.skillNaCli,
    mcpOperational: probed.mcps,
  });
}

function emptyProbe(context: { config: AppConfig }): {
  configuredWorkspace: string | null;
  configuredExists: boolean;
  cursorInstalled: boolean;
  cursorAuthenticated: boolean;
  skillOnCli: boolean;
  mcpOperational: string[];
} {
  const settings = resolveReviewSettings(context.config.review, process.env);
  return {
    configuredWorkspace: settings.workspace,
    configuredExists: settings.workspace !== null && fs.existsSync(settings.workspace),
    cursorInstalled: false,
    cursorAuthenticated: false,
    skillOnCli: false,
    mcpOperational: [],
  };
}

function emptyDiagnosis(context: { config: AppConfig }): CursorDiagnosis {
  const settings = resolveReviewSettings(context.config.review, process.env);
  return {
    workspaceDescoberto: [],
    workspaceAutorizado: null,
    workspaceConfigurado: settings.workspace,
    workspaceConfiguradoExiste: settings.workspace !== null && fs.existsSync(settings.workspace),
    cursorInstalado: false,
    cursorAutenticado: false,
    skillEncontrada: false,
    skillDisponivelNaCli: false,
    mcpConfigurado: [],
    mcpOperacional: [],
    selecaoNecessaria: false,
    descobertaNaoAutorizaExecucao: true,
  };
}

function migration(legacy: string, snapshot: string): {
  origem: string;
  destino: string;
  origemExiste: boolean;
  destinoExiste: boolean;
  credenciaisCopiadas: false;
  origemPreservada: true;
} {
  return {
    origem: legacy,
    destino: snapshot,
    origemExiste: fs.existsSync(legacy),
    destinoExiste: fs.existsSync(snapshot),
    credenciaisCopiadas: false,
    origemPreservada: true,
  };
}

function filters(parsed: ParsedArgs): {
  domain: DiscoveryDomain | null;
  type: ResourceType | null;
  availability: "sim" | "nao" | "todos";
  name: string | null;
  types: readonly ResourceType[] | null;
} {
  const domainValue = one(parsed.options, "dominio");
  const typeValue = one(parsed.options, "tipo");
  const availability = one(parsed.options, "disponivel") ?? "sim";
  if (availability !== "sim" && availability !== "nao" && availability !== "todos") {
    throw new AppError("Use --disponivel sim, nao ou todos.", "validation");
  }
  return {
    domain: domainValue === null ? null : requiredDomain(domainValue),
    type: typeValue === null ? null : requiredType(typeValue),
    availability,
    name: one(parsed.options, "nome"),
    types: null,
  };
}

function required(parsed: ParsedArgs, name: string): string {
  const value = one(parsed.options, name);
  if (value === null) throw new AppError(`Informe --${name}.`, "validation");
  return value;
}

function requiredDomain(value: string | null): DiscoveryDomain {
  if (value === null || !isDiscoveryDomain(value)) {
    throw new AppError("Domínio inválido. Use imex, aluai, pessoal, agentes ou nao-classificado.", "validation");
  }
  return value;
}

function requiredType(value: string): ResourceType {
  if (!isResourceType(value)) throw new AppError(`Tipo inválido: ${value}.`, "validation");
  return value;
}

async function real(root: string): Promise<string> {
  return fs.promises.realpath(root);
}

function writeWorkspace(configDir: string, workspace: string): void {
  fs.mkdirSync(configDir, { recursive: true });
  const file = path.join(configDir, "config.json");
  const parsed = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as unknown) : {};
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new AppError("config.json não é um objeto.", "validation");
  }
  const record = parsed as Record<string, unknown>;
  const review = typeof record.review === "object" && record.review !== null && !Array.isArray(record.review)
    ? { ...(record.review as Record<string, unknown>) }
    : {};
  review.workspace = workspace;
  if (typeof review.comando !== "string") review.comando = "cursor";
  if (typeof review.timeoutMs !== "number") review.timeoutMs = 900_000;
  record.review = review;
  const temporary = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporary, file);
}

function emit(json: boolean, value: unknown, text: () => string): void {
  if (json) printJson(value);
  else process.stdout.write(text());
}

function publicSummary(summary: Awaited<ReturnType<typeof scanDiscovery>>): unknown {
  return {
    raiz: summary.root,
    modo: summary.mode,
    diretoriosAnalisados: summary.directoriesVisited,
    recursosVistos: summary.resourcesSeen,
    inseridos: summary.inserted,
    atualizados: summary.updated,
    movidos: summary.moved,
    renomeados: summary.renamed,
    restaurados: summary.restored,
    indisponiveis: summary.unavailable,
    ambiguos: summary.ambiguous,
    errosDePermissao: summary.permissionErrors,
    linksForaDaRaiz: summary.symlinkSkips,
    duracaoMs: summary.durationMs,
    rssBytes: summary.rssBytes,
    descobertaNaoAutorizaExecucao: true,
  };
}

function renderSummary(summary: Awaited<ReturnType<typeof scanDiscovery>>): string {
  return [
    `raiz ${summary.root}`,
    `modo ${summary.mode}`,
    `diretorios ${summary.directoriesVisited}`,
    `vistos ${summary.resourcesSeen}`,
    `inseridos ${summary.inserted}`,
    `atualizados ${summary.updated}`,
    `movidos ${summary.moved}`,
    `renomeados ${summary.renamed}`,
    `restaurados ${summary.restored}`,
    `indisponiveis ${summary.unavailable}`,
    `ambiguos ${summary.ambiguous}`,
    `permissoes ${summary.permissionErrors}`,
    `links-fora ${summary.symlinkSkips}`,
    `duracao ${summary.durationMs} ms`,
    `rss ${summary.rssBytes}`,
    "descoberta nao autoriza execucao",
    "",
  ].join("\n");
}

function publicResource(resource: CatalogResource, root: string | null): unknown {
  return {
    id: resource.id,
    nome: resource.name,
    tipo: resource.type,
    dominio: resource.domain,
    dominioDetectado: resource.detectedDomain,
    caminho: root === null ? resource.relativePath : path.join(root, resource.relativePath),
    caminhoRelativo: resource.relativePath,
    status: resource.status,
    capacidades: resource.capabilities,
    autorizado: resource.authorized,
    fingerprint: resource.fingerprint,
    gitOrigin: resource.metadata.gitOrigin,
    mcpServers: resource.metadata.mcpServers,
    reviewSkill: resource.metadata.reviewSkill,
    devopsImex: resource.metadata.devopsImex,
    permissionDenied: resource.metadata.permissionDenied,
    symlinkOutside: resource.metadata.symlinkOutside,
  };
}

function renderResources(resources: CatalogResource[], root: string): string {
  if (resources.length === 0) return "Nenhum recurso.\n";
  return `${resources
    .map((resource) => `${resource.id} ${resource.type} ${resource.domain} ${resource.status} ${path.join(root, resource.relativePath)}`)
    .join("\n")}\n`;
}

function statusBody(view: { root: string; resources: CatalogResource[]; lastRun: ReturnType<typeof catalogOverview>["lastRun"]; lastFull: ReturnType<typeof catalogOverview>["lastFull"] }): unknown {
  return {
    raiz: view.root,
    recursos: view.resources.length,
    indisponiveis: view.resources.filter((resource) => resource.status === "indisponivel").length,
    ultimo: view.lastRun,
    ultimoCompleto: view.lastFull,
    cacheDesatualizado: isCacheStale(view.lastFull?.finishedAt ?? null, Date.now()),
  };
}

function renderStatus(view: { root: string; resources: CatalogResource[]; lastRun: ReturnType<typeof catalogOverview>["lastRun"]; lastFull: ReturnType<typeof catalogOverview>["lastFull"] }): string {
  const last = view.lastRun;
  return [
    `raiz ${view.root}`,
    `recursos ${view.resources.length}`,
    `indisponiveis ${view.resources.filter((resource) => resource.status === "indisponivel").length}`,
    `ultimo ${last?.finishedAt ?? "nunca"}`,
    `modo ${last?.mode ?? "nenhum"}`,
    `duracao ${last?.durationMs ?? 0} ms`,
    `rss ${last?.rssBytes ?? 0}`,
    `cache ${isCacheStale(view.lastFull?.finishedAt ?? null, Date.now()) ? "desatualizado" : "recente"}`,
    "",
  ].join("\n");
}

interface DoctorBody {
  ssdMontado: boolean;
  raiz: string;
  catalogo: string;
  inventario: string;
  integridade: string | null;
  cacheDesatualizado: boolean;
  ultimoScan: ReturnType<typeof catalogOverview>["lastRun"];
  recursos: number;
  indisponiveis: number;
  migracao: ReturnType<typeof migration>;
  cursor: CursorDiagnosis;
  descobertaNaoAutorizaExecucao: true;
  promptReady: boolean;
}

function renderDoctor(body: DoctorBody): string {
  const cursor = body.cursor;
  const lines = [
    `ssd ${body.ssdMontado ? "montado" : "ausente"}`,
    `raiz ${body.raiz}`,
    `catalogo ${body.catalogo}`,
    `integridade ${body.integridade ?? "sem-catalogo"}`,
    `cache ${body.cacheDesatualizado ? "desatualizado" : "recente"}`,
    `recursos ${body.recursos}`,
    `indisponiveis ${body.indisponiveis}`,
    `copia-sqlite ${body.migracao.destinoExiste ? body.migracao.destino : "ausente"}`,
    `credenciais-copiadas nao`,
    `cursor-instalado ${cursor.cursorInstalado ? "sim" : "nao"}`,
    `cursor-autenticado ${cursor.cursorAutenticado ? "sim" : "nao"}`,
    `workspace-configurado ${cursor.workspaceConfigurado ?? "ausente"}`,
    `workspace-configurado-existe ${cursor.workspaceConfiguradoExiste ? "sim" : "nao"}`,
    `workspace-autorizado ${cursor.workspaceAutorizado?.relativePath ?? "nenhum"}`,
    `skill-encontrada ${cursor.skillEncontrada ? "sim" : "nao"}`,
    `skill-na-cli ${cursor.skillDisponivelNaCli ? "sim" : "nao"}`,
    `mcp-configurado ${cursor.mcpConfigurado.length === 0 ? "nenhum" : cursor.mcpConfigurado.join(", ")}`,
    `mcp-operacional ${cursor.mcpOperacional.length === 0 ? "nenhum" : cursor.mcpOperacional.join(", ")}`,
    `selecao ${cursor.selecaoNecessaria ? "necessaria" : "nao"}`,
    "descoberta nao autoriza execucao",
  ];
  for (const candidate of cursor.workspaceDescoberto) {
    lines.push(`candidato ${candidate.id} ${path.join(body.raiz, candidate.relativePath)} ${candidate.signals.join(",")}`);
  }
  return `${lines.join("\n")}\n`;
}
