import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { planDiscovery } from "../../application/discovery/service.js";
import { diagnoseCursor, type CatalogResource, type CursorDiagnosis } from "../../domain/discovery.js";
import { AppError } from "../../domain/errors.js";
import { inventoryDir } from "./locations.js";
import { writeInventory } from "./inventory.js";
import {
  applyScan,
  ensureRoot,
  latestRun,
  listResources,
  listRoots,
  readCache,
  withCatalog,
  type DiscoveryRun,
} from "./store.js";
import { walkTree } from "./walk.js";

export interface ScanSummary {
  rootId: string;
  root: string;
  mode: "completo" | "incremental";
  directoriesVisited: number;
  resourcesSeen: number;
  inserted: number;
  updated: number;
  moved: number;
  renamed: number;
  restored: number;
  unavailable: number;
  ambiguous: number;
  permissionErrors: number;
  symlinkSkips: number;
  durationMs: number;
  rssBytes: number;
  resources: CatalogResource[];
}

export async function scanDiscovery(input: {
  catalogFile: string;
  root: string;
  mode: "completo" | "incremental";
  now: Date;
}): Promise<ScanSummary> {
  const started = input.now;
  let rootReal: string;
  try {
    rootReal = await fs.promises.realpath(input.root);
  } catch {
    throw new AppError("A raiz da descoberta não existe.", "not_found");
  }
  const prepared = withCatalog(input.catalogFile, (db) => {
    const root = ensureRoot(db, rootReal, started.toISOString());
    const cache = input.mode === "incremental" ? readCache(db, root.id) : [];
    return { root, cache };
  });
  const walked = await walkTree({ root: rootReal, mode: input.mode, cache: prepared.cache });
  const finished = new Date();
  return withCatalog(input.catalogFile, (db) => {
    const existing = listResources(db, prepared.root.id);
    const plan = planDiscovery(existing, walked.observations, finished.toISOString());
    const run: DiscoveryRun = {
      id: `run_${randomUUID()}`,
      rootId: prepared.root.id,
      mode: input.mode,
      startedAt: started.toISOString(),
      finishedAt: finished.toISOString(),
      directoriesVisited: walked.directoriesVisited,
      resourcesSeen: walked.observations.length,
      permissionErrors: walked.permissionErrors,
      symlinkSkips: walked.symlinkSkips,
      inserted: plan.inserts.length,
      updated: plan.updates.length,
      moved: plan.updates.filter((update) => update.moved).length,
      renamed: plan.updates.filter((update) => update.renamed).length,
      restored: plan.updates.filter((update) => update.restored).length,
      unavailable: plan.unavailableIds.length,
      durationMs: finished.getTime() - started.getTime(),
      rssBytes: process.memoryUsage().rss,
      error: null,
    };
    applyScan(db, { rootId: prepared.root.id, plan, cache: walked.cache, run });
    const resources = listResources(db, prepared.root.id);
    writeInventory(inventoryDir(path.dirname(input.catalogFile)), { root: rootReal, run, resources });
    return {
      rootId: prepared.root.id,
      root: rootReal,
      mode: input.mode,
      directoriesVisited: walked.directoriesVisited,
      resourcesSeen: walked.observations.length,
      inserted: plan.inserts.length,
      updated: plan.updates.length,
      moved: run.moved,
      renamed: run.renamed,
      restored: run.restored,
      unavailable: plan.unavailableIds.length,
      ambiguous: plan.ambiguousIds.length,
      permissionErrors: walked.permissionErrors,
      symlinkSkips: walked.symlinkSkips,
      durationMs: run.durationMs,
      rssBytes: run.rssBytes,
      resources,
    };
  });
}

export function diagnoseCatalog(
  catalogFile: string,
  input: {
    configuredWorkspace: string | null;
    configuredExists: boolean;
    cursorInstalled: boolean;
    cursorAuthenticated: boolean;
    skillOnCli: boolean;
    mcpOperational: string[];
  },
): CursorDiagnosis {
  return withCatalog(catalogFile, (db) => diagnoseCursor({ resources: listResources(db, null), ...input }));
}

export function catalogOverview(catalogFile: string, rootReal: string | null): {
  roots: ReturnType<typeof listRoots>;
  resources: CatalogResource[];
  lastRun: DiscoveryRun | null;
  lastFull: DiscoveryRun | null;
} {
  return withCatalog(catalogFile, (db) => {
    const roots = listRoots(db);
    const root = rootReal === null ? null : roots.find((item) => item.path === rootReal) ?? null;
    if (rootReal !== null && root === null) {
      return { roots, resources: [], lastRun: null, lastFull: null };
    }
    const rootId = root?.id ?? null;
    return {
      roots,
      resources: listResources(db, rootId),
      lastRun: rootId === null ? null : latestRun(db, rootId, null),
      lastFull: rootId === null ? null : latestRun(db, rootId, "completo"),
    };
  });
}
