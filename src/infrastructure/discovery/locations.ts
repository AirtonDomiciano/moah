import fs from "node:fs";
import path from "node:path";
import { AppError } from "../../domain/errors.js";
import { SSD_DATA_DIR, SSD_MOUNT } from "../../domain/discovery.js";
import { databasePath, resolveDirs } from "../paths.js";
import { parseMountTable, pathIsInside, type MountEntry } from "../storage/volume.js";

export function readMounts(): MountEntry[] {
  try {
    return parseMountTable(fs.readFileSync("/proc/mounts", "utf8"));
  } catch {
    return [];
  }
}

export function assertSsdMounted(mounts: MountEntry[]): void {
  if (!mounts.some((entry) => entry.mount === SSD_MOUNT)) {
    throw new AppError(
      "O SSD não está montado em /media/projetos. Nenhum banco ou catálogo foi criado em outro local.",
      "unavailable",
    );
  }
}

export function findCatalogFile(env: NodeJS.ProcessEnv, mounts: MountEntry[]): { file: string; missing: boolean; dataDir: string } {
  const override = env.MOAH_CATALOG_DIR?.trim() || env.MOAH_DATA_DIR?.trim();
  if (override) {
    const dataDir = path.resolve(override);
    const file = path.join(dataDir, "moah.sqlite");
    return { file, dataDir, missing: !fs.existsSync(file) };
  }
  assertSsdMounted(mounts);
  const file = path.join(SSD_DATA_DIR, "catalog.sqlite");
  return { file, dataDir: SSD_DATA_DIR, missing: !fs.existsSync(file) };
}

export function resolveScanRoot(requested: string | null, mounts: MountEntry[]): string {
  const root = path.resolve(requested ?? SSD_MOUNT);
  if (root === SSD_MOUNT || pathIsInside(SSD_MOUNT, root)) {
    assertSsdMounted(mounts);
  }
  return root;
}

export function legacyDatabaseFile(env: NodeJS.ProcessEnv): string {
  const clone: NodeJS.ProcessEnv = { ...env };
  delete clone.MOAH_DATA_DIR;
  delete clone.MOAH_CATALOG_DIR;
  return databasePath(resolveDirs(clone).dataDir);
}

export function inventoryDir(dataDir: string): string {
  return path.join(dataDir, "inventory");
}
