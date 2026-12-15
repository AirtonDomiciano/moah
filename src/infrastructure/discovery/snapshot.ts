import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import { AppError } from "../../domain/errors.js";
import { SSD_MOUNT } from "../../domain/discovery.js";
import { pathIsInside, type MountEntry } from "../storage/volume.js";
import { assertSsdMounted } from "./locations.js";

export interface SnapshotReport {
  origem: string;
  destino: string;
  backup: string;
  registrosOrigem: number;
  registrosDestino: number;
  integridadeOrigem: string;
  integridadeDestino: string;
  versaoOrigemAntes: number | null;
  versaoOrigemDepois: number | null;
  origemPreservada: true;
  credenciaisCopiadas: false;
  destinoSubstituido: false;
  walBytes: number;
  shmPresente: boolean;
  dependenciasExternas: string[];
}

export async function prepareSqliteSnapshot(input: {
  sourceFile: string;
  destinationDir: string;
  mounts: MountEntry[];
  enforceSsd: boolean;
  now: string;
}): Promise<SnapshotReport> {
  if (input.enforceSsd) {
    assertSsdMounted(input.mounts);
    if (!pathIsInside(SSD_MOUNT, input.destinationDir)) {
      throw new AppError("O destino da cópia precisa estar no SSD montado.", "validation");
    }
  }
  if (!fs.existsSync(input.sourceFile)) {
    throw new AppError("Não há banco na origem para copiar.", "not_found");
  }
  const destination = path.join(input.destinationDir, "moah.sqlite");
  if (fs.existsSync(destination)) {
    throw new AppError("O destino já tem um banco. A cópia não substitui nem apaga a origem.", "conflict");
  }
  const before = inspectFile(input.sourceFile);
  if (before.integrity !== "ok") {
    throw new AppError(`A origem não passou na verificação de integridade (${before.integrity}). Nada foi copiado.`, "persistence");
  }
  const backupDir = path.join(input.destinationDir, "migration");
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `moah-backup-${input.now.replace(/[:.]/g, "-")}.sqlite`);
  await copyConsistent(input.sourceFile, backupFile);
  const backupCheck = inspectFile(backupFile);
  if (backupCheck.integrity !== "ok" || backupCheck.records !== before.records) {
    fs.rmSync(backupFile, { force: true });
    throw new AppError("O backup consistente não conferiu com a origem. O destino não foi criado.", "persistence");
  }
  fs.copyFileSync(backupFile, destination);
  const copied = inspectFile(destination);
  const after = inspectFile(input.sourceFile);
  if (copied.integrity !== "ok" || copied.records !== before.records || !fs.existsSync(input.sourceFile)) {
    fs.rmSync(destination, { force: true });
    throw new AppError("A cópia não conferiu. A origem foi preservada e o destino incompleto foi removido.", "persistence");
  }
  const sourceDir = path.dirname(input.sourceFile);
  const external = ["contas", "voz", "ollama", "imex", "agenda"].filter((name) => fs.existsSync(path.join(sourceDir, name)));
  const report: SnapshotReport = {
    origem: input.sourceFile,
    destino: destination,
    backup: backupFile,
    registrosOrigem: before.records,
    registrosDestino: copied.records,
    integridadeOrigem: before.integrity,
    integridadeDestino: copied.integrity,
    versaoOrigemAntes: before.version,
    versaoOrigemDepois: after.version,
    origemPreservada: true,
    credenciaisCopiadas: false,
    destinoSubstituido: false,
    walBytes: walBytes(input.sourceFile),
    shmPresente: fs.existsSync(`${input.sourceFile}-shm`),
    dependenciasExternas: external,
  };
  fs.writeFileSync(path.join(backupDir, "relatorio.json"), `${JSON.stringify({ ...report, dependenciasNaoCopiadas: external }, null, 2)}\n`);
  return report;
}

async function copyConsistent(source: string, destination: string): Promise<void> {
  const db = new DatabaseSync(source, { readOnly: true, timeout: 5000 });
  try {
    await backup(db, destination);
  } finally {
    db.close();
  }
}

function inspectFile(file: string): { integrity: string; records: number; version: number | null } {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
  try {
    const integrityRow = db.prepare("PRAGMA integrity_check").get() as { integrity_check?: string } | undefined;
    const countRow = db.prepare("SELECT COUNT(*) AS total FROM records").get() as { total?: number } | undefined;
    const versionRow = db.prepare("SELECT MAX(version) AS version FROM schema_migrations").get() as { version?: number | null } | undefined;
    return {
      integrity: integrityRow?.integrity_check ?? "falha",
      records: typeof countRow?.total === "number" ? countRow.total : 0,
      version: typeof versionRow?.version === "number" ? versionRow.version : null,
    };
  } finally {
    db.close();
  }
}

function walBytes(file: string): number {
  const wal = `${file}-wal`;
  if (!fs.existsSync(wal)) return 0;
  return fs.statSync(wal).size;
}
