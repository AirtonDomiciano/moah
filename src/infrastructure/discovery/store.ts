import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AppError } from "../../domain/errors.js";
import {
  emptyMetadata,
  isDiscoveryDomain,
  isResourceType,
  rootIdFor,
  type CatalogResource,
  type DiscoveryDomain,
  type Observation,
  type ReconcilePlan,
  type ResourceMetadata,
  type ResourceStatus,
} from "../../domain/discovery.js";
import type { WalkCacheEntry } from "./walk.js";
import { acquireProcessLock } from "../storage/lock.js";
import { openDatabase } from "../storage/database.js";
import { asRow, nullableString, requiredNumber, requiredString } from "../storage/rows.js";
import { runInTransaction } from "../storage/transaction.js";

export interface DiscoveryRoot {
  id: string;
  path: string;
  createdAt: string;
}

export interface DiscoveryRun {
  id: string;
  rootId: string;
  mode: string;
  startedAt: string;
  finishedAt: string;
  directoriesVisited: number;
  resourcesSeen: number;
  permissionErrors: number;
  symlinkSkips: number;
  inserted: number;
  updated: number;
  moved: number;
  renamed: number;
  restored: number;
  unavailable: number;
  durationMs: number;
  rssBytes: number;
  error: string | null;
}

export function withCatalog<T>(filePath: string, fn: (db: DatabaseSync) => T): T {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const release = acquireProcessLock(`${filePath}.lock`);
  try {
    const db = openDatabase(filePath);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  } finally {
    release();
  }
}

export function ensureRoot(db: DatabaseSync, realPath: string, now: string): DiscoveryRoot {
  const id = rootIdFor(realPath);
  const existing = asRow(db.prepare("SELECT id, path, created_at FROM discovery_roots WHERE id = ?").get(id));
  if (existing) {
    return { id: requiredString(existing, "id"), path: requiredString(existing, "path"), createdAt: requiredString(existing, "created_at") };
  }
  db.prepare("INSERT INTO discovery_roots (id, path, created_at) VALUES (?, ?, ?)").run(id, realPath, now);
  return { id, path: realPath, createdAt: now };
}

export function listResources(db: DatabaseSync, rootId: string | null): CatalogResource[] {
  const rows = rootId === null
    ? db.prepare(RESOURCE_SQL).all()
    : db.prepare(`${RESOURCE_SQL} WHERE resources.root_id = ?`).all(rootId);
  return rows.map((row) => mapResource(asRow(row)));
}

export function listRoots(db: DatabaseSync): DiscoveryRoot[] {
  return db
    .prepare("SELECT id, path, created_at FROM discovery_roots ORDER BY path")
    .all()
    .map((row) => {
      const record = asRow(row);
      if (record === undefined) {
        throw new Error("Raiz ausente.");
      }
      return { id: requiredString(record, "id"), path: requiredString(record, "path"), createdAt: requiredString(record, "created_at") };
    });
}

export function latestRun(db: DatabaseSync, rootId: string, mode: string | null): DiscoveryRun | null {
  const row = mode === null
    ? asRow(db.prepare("SELECT * FROM discovery_runs WHERE root_id = ? ORDER BY finished_at DESC LIMIT 1").get(rootId))
    : asRow(db.prepare("SELECT * FROM discovery_runs WHERE root_id = ? AND mode = ? ORDER BY finished_at DESC LIMIT 1").get(rootId, mode));
  return row === undefined ? null : mapRun(row);
}

export function readCache(db: DatabaseSync, rootId: string): WalkCacheEntry[] {
  return db
    .prepare("SELECT relative_path, signature, observations_json FROM discovery_dir_cache WHERE root_id = ?")
    .all(rootId)
    .map((row) => {
      const record = asRow(row);
      if (record === undefined) return null;
      const parsed = JSON.parse(requiredString(record, "observations_json")) as Observation[];
      return {
        relativePath: requiredString(record, "relative_path"),
        signature: requiredString(record, "signature"),
        observations: Array.isArray(parsed) ? parsed : [],
      };
    })
    .filter((entry): entry is WalkCacheEntry => entry !== null);
}

export function applyScan(
  db: DatabaseSync,
  input: {
    rootId: string;
    plan: ReconcilePlan;
    cache: WalkCacheEntry[];
    run: Omit<DiscoveryRun, "rootId">;
  },
): void {
  runInTransaction(db, () => {
    const now = input.run.finishedAt;
    const mark = db.prepare("UPDATE resources SET status = ?, verified_at = ? WHERE id = ?");
    for (const id of input.plan.unavailableIds) mark.run("indisponivel", now, id);
    for (const id of input.plan.ambiguousIds) mark.run("ambiguo", now, id);
    const pending = db.prepare("UPDATE resources SET relative_path = ? WHERE id = ?");
    for (const update of input.plan.updates) {
      if (update.observation.relativePath !== currentPath(db, update.id)) {
        pending.run(`~moah-pending~/${update.id}`, update.id);
      }
    }
    const updateSql = db.prepare(
      `UPDATE resources SET
        name = ?, type = ?, domain = ?, relative_path = ?, fingerprint = ?, capabilities_json = ?,
        metadata_json = ?, status = 'disponivel', updated_at = ?, verified_at = ?, inode_key = ?
      WHERE id = ?`,
    );
    for (const update of input.plan.updates) {
      const observation = update.observation;
      updateSql.run(
        observation.name,
        observation.type,
        observation.domain,
        observation.relativePath,
        observation.fingerprint,
        JSON.stringify(observation.capabilities),
        JSON.stringify(observation.metadata),
        update.updatedAt,
        update.verifiedAt,
        observation.inodeKey,
        update.id,
      );
    }
    const insert = db.prepare(
      `INSERT INTO resources (
        id, root_id, name, type, domain, relative_path, fingerprint, capabilities_json, metadata_json,
        status, discovered_at, updated_at, verified_at, inode_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const created of input.plan.inserts) {
      const observation = created.observation;
      insert.run(
        created.id,
        input.rootId,
        observation.name,
        observation.type,
        observation.domain,
        observation.relativePath,
        observation.fingerprint,
        JSON.stringify(observation.capabilities),
        JSON.stringify(observation.metadata),
        created.status,
        created.discoveredAt,
        created.discoveredAt,
        created.discoveredAt,
        observation.inodeKey,
      );
    }
    db.prepare("DELETE FROM discovery_dir_cache WHERE root_id = ?").run(input.rootId);
    const cacheInsert = db.prepare(
      "INSERT INTO discovery_dir_cache (root_id, relative_path, signature, observations_json) VALUES (?, ?, ?, ?)",
    );
    for (const entry of input.cache) {
      cacheInsert.run(input.rootId, entry.relativePath, entry.signature, JSON.stringify(entry.observations));
    }
    db.prepare(
      `INSERT INTO discovery_runs (
        id, root_id, mode, started_at, finished_at, dirs_visited, resources_seen, permission_errors,
        symlink_skips, inserted, updated, moved, renamed, restored, unavailable, duration_ms, rss_bytes, error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.run.id,
      input.rootId,
      input.run.mode,
      input.run.startedAt,
      input.run.finishedAt,
      input.run.directoriesVisited,
      input.run.resourcesSeen,
      input.run.permissionErrors,
      input.run.symlinkSkips,
      input.run.inserted,
      input.run.updated,
      input.run.moved,
      input.run.renamed,
      input.run.restored,
      input.run.unavailable,
      input.run.durationMs,
      input.run.rssBytes,
      input.run.error,
    );
  });
}

export function setOverride(
  db: DatabaseSync,
  resourceId: string,
  patch: { domain: DiscoveryDomain | null; authorized: boolean | null },
  now: string,
): CatalogResource {
  const current = asRow(db.prepare("SELECT id FROM resources WHERE id = ?").get(resourceId));
  if (current === undefined) {
    throw new AppError("Recurso não encontrado no catálogo.", "not_found");
  }
  const existing = asRow(db.prepare("SELECT domain, authorized FROM resource_overrides WHERE resource_id = ?").get(resourceId));
  const domain = patch.domain ?? (existing ? nullableString(existing, "domain") : null);
  const authorized = patch.authorized ?? (existing ? requiredNumber(existing, "authorized") === 1 : false);
  if (existing === undefined) {
    db.prepare("INSERT INTO resource_overrides (resource_id, domain, authorized, updated_at) VALUES (?, ?, ?, ?)").run(
      resourceId,
      domain,
      authorized ? 1 : 0,
      now,
    );
  } else {
    db.prepare("UPDATE resource_overrides SET domain = ?, authorized = ?, updated_at = ? WHERE resource_id = ?").run(
      domain,
      authorized ? 1 : 0,
      now,
      resourceId,
    );
  }
  const resource = listResources(db, null).find((item) => item.id === resourceId);
  if (resource === undefined) {
    throw new AppError("Recurso não encontrado no catálogo.", "not_found");
  }
  return resource;
}

export function authorizeResource(db: DatabaseSync, resourceId: string, now: string): CatalogResource {
  const resource = listResources(db, null).find((item) => item.id === resourceId);
  if (resource === undefined) {
    throw new AppError("Recurso não encontrado no catálogo.", "not_found");
  }
  runInTransaction(db, () => {
    clearAuthorizations(db, resource.rootId);
    setOverride(db, resourceId, { domain: null, authorized: true }, now);
  });
  const updated = listResources(db, null).find((item) => item.id === resourceId);
  if (updated === undefined) {
    throw new AppError("Recurso não encontrado no catálogo.", "not_found");
  }
  return updated;
}

export function clearAuthorizations(db: DatabaseSync, rootId: string): void {
  db.prepare(
    `UPDATE resource_overrides SET authorized = 0
     WHERE resource_id IN (SELECT id FROM resources WHERE root_id = ?)`,
  ).run(rootId);
}

export function integrityOf(db: DatabaseSync): string {
  const row = asRow(db.prepare("PRAGMA integrity_check").get());
  return row ? requiredString(row, "integrity_check") : "falha";
}

const RESOURCE_SQL = `
SELECT resources.id, resources.root_id, resources.name, resources.type, resources.domain, resources.relative_path,
  resources.fingerprint, resources.capabilities_json, resources.metadata_json, resources.status,
  resources.discovered_at, resources.updated_at, resources.verified_at, resources.inode_key,
  resource_overrides.domain AS domain_override, resource_overrides.authorized
FROM resources
LEFT JOIN resource_overrides ON resource_overrides.resource_id = resources.id
`;

function currentPath(db: DatabaseSync, id: string): string {
  const row = asRow(db.prepare("SELECT relative_path FROM resources WHERE id = ?").get(id));
  return row ? requiredString(row, "relative_path") : "";
}

function mapResource(row: Record<string, unknown> | undefined): CatalogResource {
  if (row === undefined) {
    throw new Error("Recurso ausente.");
  }
  const detected = requiredString(row, "domain");
  if (!isDiscoveryDomain(detected)) {
    throw new Error(`Domínio gravado inválido: ${detected}`);
  }
  const type = requiredString(row, "type");
  if (!isResourceType(type)) {
    throw new Error(`Tipo gravado inválido: ${type}`);
  }
  const override = nullableString(row, "domain_override");
  const domain = override !== null && isDiscoveryDomain(override) ? override : detected;
  const status = requiredString(row, "status");
  return {
    id: requiredString(row, "id"),
    rootId: requiredString(row, "root_id"),
    name: requiredString(row, "name"),
    type,
    domain,
    detectedDomain: detected,
    relativePath: requiredString(row, "relative_path"),
    fingerprint: requiredString(row, "fingerprint"),
    capabilities: parseStringArray(requiredString(row, "capabilities_json")),
    metadata: parseMetadata(requiredString(row, "metadata_json")),
    status: status as ResourceStatus,
    discoveredAt: requiredString(row, "discovered_at"),
    updatedAt: requiredString(row, "updated_at"),
    verifiedAt: requiredString(row, "verified_at"),
    inodeKey: nullableString(row, "inode_key"),
    authorized: row.authorized === 1,
  };
}

function mapRun(row: Record<string, unknown>): DiscoveryRun {
  return {
    id: requiredString(row, "id"),
    rootId: requiredString(row, "root_id"),
    mode: requiredString(row, "mode"),
    startedAt: requiredString(row, "started_at"),
    finishedAt: requiredString(row, "finished_at"),
    directoriesVisited: requiredNumber(row, "dirs_visited"),
    resourcesSeen: requiredNumber(row, "resources_seen"),
    permissionErrors: requiredNumber(row, "permission_errors"),
    symlinkSkips: requiredNumber(row, "symlink_skips"),
    inserted: requiredNumber(row, "inserted"),
    updated: requiredNumber(row, "updated"),
    moved: requiredNumber(row, "moved"),
    renamed: requiredNumber(row, "renamed"),
    restored: requiredNumber(row, "restored"),
    unavailable: requiredNumber(row, "unavailable"),
    durationMs: requiredNumber(row, "duration_ms"),
    rssBytes: requiredNumber(row, "rss_bytes"),
    error: nullableString(row, "error"),
  };
}

function parseStringArray(text: string): string[] {
  const parsed = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item): item is string => typeof item === "string");
}

function parseMetadata(text: string): ResourceMetadata {
  const base = emptyMetadata();
  const parsed = JSON.parse(text) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return base;
  const record = parsed as Record<string, unknown>;
  return {
    gitOrigin: typeof record.gitOrigin === "string" ? record.gitOrigin : null,
    gitHead: typeof record.gitHead === "string" ? record.gitHead : null,
    packageName: typeof record.packageName === "string" ? record.packageName : null,
    indicators: stringArray(record.indicators),
    mcpServers: stringArray(record.mcpServers),
    devopsImex: record.devopsImex === true,
    reviewSkill: record.reviewSkill === true,
    envPresent: record.envPresent === true,
    permissionDenied: record.permissionDenied === true,
    symlink: record.symlink === true,
    symlinkOutside: record.symlinkOutside === true,
    symlinkTarget: typeof record.symlinkTarget === "string" ? record.symlinkTarget : null,
    modelFormats: stringArray(record.modelFormats),
    modelCount: typeof record.modelCount === "number" ? record.modelCount : 0,
    signals: stringArray(record.signals),
    ambiguousCandidates: stringArray(record.ambiguousCandidates),
  };
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}
