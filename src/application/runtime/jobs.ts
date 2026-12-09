import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { AppError } from "../../domain/errors.js";
import { openDatabase } from "../../infrastructure/storage/database.js";
import { acquireProcessLock } from "../../infrastructure/storage/lock.js";
import { databasePath } from "../../infrastructure/paths.js";
import { runInTransaction } from "../../infrastructure/storage/transaction.js";

export type JobState = "pendente" | "executando" | "concluida" | "falha" | "cancelada" | "incerta";

export interface JobRow {
  id: string;
  kind: string;
  state: JobState;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
  error: string | null;
  checkpoint: unknown;
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobContext {
  dataDir: string;
  now: () => Date;
}

export function enqueueJob(
  context: JobContext,
  input: { kind: string; payload: Record<string, unknown>; idempotencyKey: string | null; maxAttempts?: number },
): JobRow {
  return withJobs(context.dataDir, (db) => {
    if (input.idempotencyKey) {
      const existing = db.prepare("SELECT * FROM jobs WHERE idempotency_key = ?").get(input.idempotencyKey) as
        | Record<string, unknown>
        | undefined;
      if (existing) {
        return mapJob(existing);
      }
    }
    const now = context.now().toISOString();
    const id = `job_${randomUUID()}`;
    db.prepare(
      `INSERT INTO jobs (
        id, kind, state, payload_json, attempts, max_attempts, error, checkpoint_json, idempotency_key,
        created_at, updated_at, started_at, finished_at
      ) VALUES (?, ?, 'pendente', ?, 0, ?, NULL, NULL, ?, ?, ?, NULL, NULL)`,
    ).run(id, input.kind, JSON.stringify(input.payload), input.maxAttempts ?? 3, input.idempotencyKey, now, now);
    return requireJob(db, id);
  });
}

export function claimNext(context: JobContext): JobRow | null {
  return withJobs(context.dataDir, (db) =>
    runInTransaction(db, () => {
      // lembrete_local e aviso_agenda permanecem pendentes até o laço de voz registrar a fala.
      // O worker do serviço não fala e não pode marcar esses tipos como entregues.
      const row = db
        .prepare(
          `SELECT id FROM jobs
           WHERE state = 'pendente' AND kind NOT IN ('lembrete_local', 'aviso_agenda')
           ORDER BY created_at LIMIT 1`,
        )
        .get() as { id: string } | undefined;
      if (!row) {
        return null;
      }
      const now = context.now().toISOString();
      const result = db
        .prepare(
          `UPDATE jobs
           SET state = 'executando', attempts = attempts + 1, started_at = ?, updated_at = ?
           WHERE id = ? AND state = 'pendente'`,
        )
        .run(now, now, row.id);
      if (Number(result.changes) !== 1) {
        return null;
      }
      return requireJob(db, row.id);
    }),
  );
}

export function finishJob(context: JobContext, id: string, checkpoint: unknown, done: boolean, error: string | null): JobRow {
  return withJobs(context.dataDir, (db) => {
    const current = requireJob(db, id);
    if (current.state === "cancelada") {
      return current;
    }
    const now = context.now().toISOString();
    let state: JobState = done ? "concluida" : "pendente";
    if (error) {
      state = current.attempts >= current.maxAttempts ? "falha" : "pendente";
    }
    db.prepare(
      `UPDATE jobs
       SET state = ?, checkpoint_json = ?, error = ?, updated_at = ?, finished_at = ?
       WHERE id = ? AND state = 'executando'`,
    ).run(state, checkpoint === undefined ? null : JSON.stringify(checkpoint), error, now, state === "concluida" || state === "falha" ? now : null, id);
    return requireJob(db, id);
  });
}

export function cancelJob(context: JobContext, id: string): JobRow {
  return withJobs(context.dataDir, (db) => {
    const now = context.now().toISOString();
    const result = db
      .prepare(
        `UPDATE jobs SET state = 'cancelada', updated_at = ?, finished_at = ?
         WHERE id = ? AND state IN ('pendente', 'executando')`,
      )
      .run(now, now, id);
    if (Number(result.changes) !== 1) {
      const current = selectJob(db, id);
      if (!current) {
        throw new AppError(`Tarefa não encontrada: ${id}.`, "not_found");
      }
      throw new AppError(`A tarefa está ${current.state} e não pode ser cancelada.`, "conflict");
    }
    return requireJob(db, id);
  });
}

export function recoverExecuting(context: JobContext): number {
  return withJobs(context.dataDir, (db) => {
    const now = context.now().toISOString();
    const result = db
      .prepare("UPDATE jobs SET state = 'incerta', updated_at = ? WHERE state = 'executando'")
      .run(now);
    return Number(result.changes);
  });
}

export function jobCounts(dataDir: string): Record<JobState, number> {
  return withJobs(dataDir, (db) => {
    const rows = db.prepare("SELECT state, COUNT(*) AS total FROM jobs GROUP BY state").all() as unknown as Array<{
      state: JobState;
      total: number;
    }>;
    const counts: Record<JobState, number> = {
      pendente: 0,
      executando: 0,
      concluida: 0,
      falha: 0,
      cancelada: 0,
      incerta: 0,
    };
    for (const row of rows) {
      counts[row.state] = Number(row.total);
    }
    return counts;
  });
}

/** Fecha um lembrete local ainda pendente. Não marca entrega se a fala falhou. */
export function settlePendingReminder(
  context: JobContext,
  id: string,
  delivered: boolean,
  error: string | null,
): { changed: boolean; state: JobState | null } {
  return withJobs(context.dataDir, (db) => {
    const current = selectJob(db, id);
    if (!current || current.kind !== "lembrete_local" || current.state !== "pendente") {
      return { changed: false, state: current?.state ?? null };
    }
    const now = context.now().toISOString();
    const state: JobState = delivered ? "concluida" : "falha";
    const checkpoint = delivered ? { entregue: true, falado: true } : { entregue: false, falado: false };
    const result = db
      .prepare(
        `UPDATE jobs
         SET state = ?, checkpoint_json = ?, error = ?, updated_at = ?, finished_at = ?
         WHERE id = ? AND kind = 'lembrete_local' AND state = 'pendente'`,
      )
      .run(state, JSON.stringify(checkpoint), delivered ? null : error, now, now, id);
    return { changed: Number(result.changes) === 1, state };
  });
}

/** Próximo ciclo da recorrência. Não marca entrega e não recupera avisos atrasados. */
export function continueRecurringReminder(
  context: JobContext,
  id: string,
  spoke: boolean,
  error: string | null,
): { changed: boolean; state: JobState | null; fireAt: string | null } {
  return withJobs(context.dataDir, (db) => {
    const current = selectJob(db, id);
    if (!current || current.kind !== "lembrete_local" || current.state !== "pendente" || current.payload.recorrente !== true) {
      return { changed: false, state: current?.state ?? null, fireAt: null };
    }
    const intervalo = Number(current.payload.intervaloSegundos);
    if (!Number.isInteger(intervalo) || intervalo < 1) {
      return { changed: false, state: current.state, fireAt: null };
    }
    const now = context.now();
    const fireAt = new Date(now.getTime() + intervalo * 1000).toISOString();
    const payload = { ...current.payload, fireAt };
    const checkpoint = { entregue: false, falado: spoke, recorrente: true };
    const result = db
      .prepare(
        `UPDATE jobs
         SET payload_json = ?, checkpoint_json = ?, error = ?, updated_at = ?, finished_at = NULL
         WHERE id = ? AND kind = 'lembrete_local' AND state = 'pendente'`,
      )
      .run(JSON.stringify(payload), JSON.stringify(checkpoint), spoke ? null : error, now.toISOString(), id);
    return { changed: Number(result.changes) === 1, state: "pendente", fireAt };
  });
}

export function cancelPendingLocalReminder(context: JobContext, id: string): boolean {
  return withJobs(context.dataDir, (db) => {
    const now = context.now().toISOString();
    const result = db
      .prepare(
        `UPDATE jobs
         SET state = 'cancelada', checkpoint_json = ?, error = NULL, updated_at = ?, finished_at = ?
         WHERE id = ? AND kind = 'lembrete_local' AND state = 'pendente'`,
      )
      .run(JSON.stringify({ entregue: false, cancelado: true }), now, now, id);
    return Number(result.changes) === 1;
  });
}

export function listJobsByKind(dataDir: string, kind: string): JobRow[] {
  return withJobs(dataDir, (db) => {
    const rows = db.prepare("SELECT * FROM jobs WHERE kind = ? ORDER BY created_at").all(kind) as unknown as Array<
      Record<string, unknown>
    >;
    return rows.map((row) => mapJob(row));
  });
}

export function updatePendingLocalReminder(
  context: JobContext,
  id: string,
  payload: Record<string, unknown>,
): boolean {
  return withJobs(context.dataDir, (db) => {
    const now = context.now().toISOString();
    const result = db
      .prepare(
        `UPDATE jobs
         SET payload_json = ?, updated_at = ?
         WHERE id = ? AND kind = 'lembrete_local' AND state = 'pendente'`,
      )
      .run(JSON.stringify(payload), now, id);
    return Number(result.changes) === 1;
  });
}

export const AGENDA_NOTICE_KIND = "aviso_agenda";

/** Reserva o aviso para um processo. Outro processo não fala o mesmo job enquanto a reserva vale. */
export function reservePendingJob(
  context: JobContext,
  id: string,
  kind: string,
  untilIso: string,
  pid: number,
): boolean {
  return withJobs(context.dataDir, (db) => {
    const current = selectJob(db, id);
    if (!current || current.kind !== kind || current.state !== "pendente") {
      return false;
    }
    const until = Date.parse(String(current.payload.reservaAte ?? ""));
    if (Number.isFinite(until) && until > context.now().getTime()) {
      return false;
    }
    const now = context.now().toISOString();
    const payload = { ...current.payload, reservaAte: untilIso, reservaPid: pid };
    const result = db
      .prepare(
        `UPDATE jobs SET payload_json = ?, updated_at = ? WHERE id = ? AND kind = ? AND state = 'pendente'`,
      )
      .run(JSON.stringify(payload), now, id, kind);
    return Number(result.changes) === 1;
  });
}

export function replacePendingJobPayload(
  context: JobContext,
  id: string,
  kind: string,
  payload: Record<string, unknown>,
): boolean {
  return withJobs(context.dataDir, (db) => {
    const now = context.now().toISOString();
    const result = db
      .prepare(
        `UPDATE jobs
         SET payload_json = ?, updated_at = ?
         WHERE id = ? AND kind = ? AND state = 'pendente'`,
      )
      .run(JSON.stringify(payload), now, id, kind);
    return Number(result.changes) === 1;
  });
}

/** Encerra um job pendente do tipo informado. Com releaseKey, a mesma chave pode nascer de novo. */
export function cancelPendingTypedJob(
  context: JobContext,
  id: string,
  kind: string,
  checkpoint: unknown,
  releaseKey: boolean,
): boolean {
  return withJobs(context.dataDir, (db) => {
    const now = context.now().toISOString();
    const result = db
      .prepare(
        `UPDATE jobs
         SET state = 'cancelada', checkpoint_json = ?, error = NULL, updated_at = ?, finished_at = ?,
             idempotency_key = CASE WHEN ? = 1 THEN NULL ELSE idempotency_key END
         WHERE id = ? AND kind = ? AND state = 'pendente'`,
      )
      .run(JSON.stringify(checkpoint), now, now, releaseKey ? 1 : 0, id, kind);
    return Number(result.changes) === 1;
  });
}

export function concludePendingTypedJob(
  context: JobContext,
  id: string,
  kind: string,
  state: "concluida" | "falha",
  checkpoint: unknown,
  error: string | null,
): boolean {
  return withJobs(context.dataDir, (db) => {
    const now = context.now().toISOString();
    const result = db
      .prepare(
        `UPDATE jobs
         SET state = ?, checkpoint_json = ?, error = ?, updated_at = ?, finished_at = ?
         WHERE id = ? AND kind = ? AND state = 'pendente'`,
      )
      .run(state, JSON.stringify(checkpoint), error, now, now, id, kind);
    return Number(result.changes) === 1;
  });
}

export function countJobs(dataDir: string): number {
  return withJobs(dataDir, (db) => {
    const row = db.prepare("SELECT COUNT(*) AS total FROM jobs").get() as { total: number };
    return Number(row.total);
  });
}

function withJobs<T>(dataDir: string, fn: (db: DatabaseSync) => T): T {
  const file = databasePath(dataDir);
  const release = acquireProcessLock(`${file}.lock`);
  try {
    const db = openDatabase(file);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  } finally {
    release();
  }
}

function requireJob(db: DatabaseSync, id: string): JobRow {
  const row = selectJob(db, id);
  if (!row) {
    throw new AppError(`Tarefa não encontrada: ${id}.`, "not_found");
  }
  return row;
}

function selectJob(db: DatabaseSync, id: string): JobRow | null {
  const row = db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  return row ? mapJob(row) : null;
}

function mapJob(row: Record<string, unknown>): JobRow {
  return {
    id: String(row.id),
    kind: String(row.kind),
    state: String(row.state) as JobState,
    payload: JSON.parse(String(row.payload_json)) as Record<string, unknown>,
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    error: row.error === null ? null : String(row.error),
    checkpoint: row.checkpoint_json === null ? null : JSON.parse(String(row.checkpoint_json)),
    idempotencyKey: row.idempotency_key === null ? null : String(row.idempotency_key),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
