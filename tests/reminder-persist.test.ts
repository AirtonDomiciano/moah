import assert from "node:assert/strict";
import test from "node:test";
import { claimNext, continueRecurringReminder, enqueueJob, listJobsByKind, settlePendingReminder } from "../src/application/runtime/jobs.js";
import {
  nextDueLocalReminder,
  processSessionReminders,
  REMINDER_PERSISTED_WARNING,
  REMINDER_RECURRING_WARNING,
} from "../src/application/reminders/index.js";
import { handleVoiceRequest } from "../src/application/voice/voice-request.js";
import { cliWorkspace, runCli } from "./helpers.js";

test("lembrete permanece na fila depois que a memória da sessão some", () => {
  const workspace = cliWorkspace();
  processSessionReminders.clear();
  const start = new Date("2026-11-30T15:00:00.000Z");
  let now = start;
  const context = {
    dataDir: workspace.dataDir,
    timeZone: "America/Sao_Paulo",
    now: () => now,
  };
  try {
    const created = handleVoiceRequest(context, "imex", "Me lembre de beber água daqui a 2 minutos.");
    assert.equal(created.status, "ok");
    assert.ok(created.speak?.includes(REMINDER_PERSISTED_WARNING));
    const createdJob = listJobsByKind(workspace.dataDir, "lembrete_local")[0];
    assert.ok(createdJob);
    assert.equal(createdJob.payload.domain, "imex");
    assert.equal(createdJob.state, "pendente");

    processSessionReminders.clear();
    assert.equal(processSessionReminders.list().length, 0);
    now = new Date(start.getTime() + 60_000);
    assert.equal(nextDueLocalReminder(workspace.dataDir, "imex", now), null);
    assert.equal(listJobsByKind(workspace.dataDir, "lembrete_local")[0]?.state, "pendente");
    assert.equal(listJobsByKind(workspace.dataDir, "lembrete_local")[0]?.payload.fireAt, createdJob.payload.fireAt);

    const changed = handleVoiceRequest(context, "imex", "Alterar o lembrete de beber água para 30 segundos.");
    assert.match(changed.speak ?? "", /Lembrete alterado: beber água em 30 segundos/);
    assert.ok(changed.speak?.includes(REMINDER_PERSISTED_WARNING));
    processSessionReminders.clear();
    const updated = listJobsByKind(workspace.dataDir, "lembrete_local")[0];
    assert.equal(updated?.id, createdJob.id);
    assert.equal(updated?.state, "pendente");
    assert.equal(updated?.payload.fireAt, new Date(now.getTime() + 30_000).toISOString());
    assert.equal(nextDueLocalReminder(workspace.dataDir, "pessoal", new Date(now.getTime() + 30_000)), null);

    now = new Date(now.getTime() + 30_000);
    const due = nextDueLocalReminder(workspace.dataDir, "imex", now);
    assert.equal(due?.id, createdJob.id);
    assert.equal(due?.recorrente, false);
    assert.equal(nextDueLocalReminder(workspace.dataDir, "pessoal", now), null);
    const settled = settlePendingReminder({ dataDir: workspace.dataDir, now: () => now }, createdJob.id, true, null);
    assert.equal(settled.changed, true);
    assert.equal(settled.state, "concluida");
    assert.equal(nextDueLocalReminder(workspace.dataDir, "imex", now), null);

    const again = handleVoiceRequest(context, "imex", "Me lembre de alongar daqui a 1 minuto.");
    assert.equal(again.status, "ok");
    const second = listJobsByKind(workspace.dataDir, "lembrete_local").find((job) => job.payload.texto === "alongar");
    assert.ok(second);
    processSessionReminders.clear();
    const cancelled = handleVoiceRequest(context, "imex", "Cancelar o lembrete de alongar.");
    assert.match(cancelled.speak ?? "", /Lembrete cancelado: alongar/);
    processSessionReminders.clear();
    assert.equal(
      listJobsByKind(workspace.dataDir, "lembrete_local").find((job) => job.id === second.id)?.state,
      "cancelada",
    );
    assert.equal(nextDueLocalReminder(workspace.dataDir, "imex", new Date(now.getTime() + 60_000)), null);
    const otherDomain = handleVoiceRequest(context, "pessoal", "Cancelar o lembrete de alongar.");
    assert.match(otherDomain.speak ?? "", /Não encontrei um lembrete pendente de alongar/);
  } finally {
    processSessionReminders.clear();
    workspace.cleanup();
  }
});

test("recorrência atrasada anuncia uma vez e segue a partir da reabertura", () => {
  const workspace = cliWorkspace();
  processSessionReminders.clear();
  const start = new Date("2026-11-30T15:00:00.000Z");
  let now = start;
  const context = {
    dataDir: workspace.dataDir,
    timeZone: "America/Sao_Paulo",
    now: () => now,
  };
  try {
    const created = handleVoiceRequest(context, "pessoal", "Lembrete de água a cada 30 segundos.");
    assert.ok(created.speak?.includes(REMINDER_RECURRING_WARNING));
    const job = listJobsByKind(workspace.dataDir, "lembrete_local")[0];
    assert.ok(job);
    processSessionReminders.clear();

    const intervalo = 30_000;
    now = new Date(start.getTime() + intervalo * 12);
    const late = nextDueLocalReminder(workspace.dataDir, "pessoal", now);
    assert.equal(late?.id, job.id);
    assert.equal(late?.recorrente, true);
    assert.equal(listJobsByKind(workspace.dataDir, "lembrete_local").filter((row) => row.state === "pendente").length, 1);

    const advanced = continueRecurringReminder({ dataDir: workspace.dataDir, now: () => now }, job.id, true, null);
    assert.equal(advanced.changed, true);
    assert.equal(advanced.fireAt, new Date(now.getTime() + intervalo).toISOString());
    assert.notEqual(advanced.fireAt, new Date(start.getTime() + intervalo * 2).toISOString());
    assert.equal(nextDueLocalReminder(workspace.dataDir, "pessoal", now), null);
    assert.equal(
      listJobsByKind(workspace.dataDir, "lembrete_local").find((row) => row.id === job.id)?.state,
      "pendente",
    );

    const changed = handleVoiceRequest(context, "pessoal", "Alterar o lembrete de água para a cada 1 minuto.");
    assert.match(changed.speak ?? "", /a cada 1 minuto/);
    processSessionReminders.clear();
    const updated = listJobsByKind(workspace.dataDir, "lembrete_local").find((row) => row.id === job.id);
    assert.equal(updated?.payload.intervaloSegundos, 60);
    assert.equal(updated?.payload.fireAt, new Date(now.getTime() + 60_000).toISOString());
    const removed = handleVoiceRequest(context, "pessoal", "Cancelar o lembrete de água.");
    assert.match(removed.speak ?? "", /Lembrete recorrente cancelado: água/);
    processSessionReminders.clear();
    assert.equal(listJobsByKind(workspace.dataDir, "lembrete_local").find((row) => row.id === job.id)?.state, "cancelada");
    assert.equal(nextDueLocalReminder(workspace.dataDir, "pessoal", new Date(now.getTime() + 120_000)), null);
  } finally {
    processSessionReminders.clear();
    workspace.cleanup();
  }
});

test("outro processo lê a mesma fila e o serviço não entrega o lembrete", () => {
  const workspace = cliWorkspace();
  try {
    const created = runCli(
      ["voz", "pedido", "--dominio", "imex", "--texto", "Me lembre de beber água daqui a 2 minutos."],
      workspace.env,
    );
    assert.equal(created.status, 0);
    assert.ok(created.stdout.includes(REMINDER_PERSISTED_WARNING));
    const before = listJobsByKind(workspace.dataDir, "lembrete_local");
    assert.equal(before.length, 1);
    assert.equal(before[0]?.state, "pendente");
    assert.equal(before[0]?.payload.domain, "imex");

    const changed = runCli(
      ["voz", "pedido", "--dominio", "imex", "--texto", "Alterar o lembrete de beber água para 45 segundos."],
      workspace.env,
    );
    assert.equal(changed.status, 0);
    assert.match(changed.stdout, /Lembrete alterado: beber água em 45 segundos/);
    const after = listJobsByKind(workspace.dataDir, "lembrete_local");
    assert.equal(after.length, 1);
    assert.equal(after[0]?.id, before[0]?.id);
    assert.notEqual(after[0]?.payload.fireAt, before[0]?.payload.fireAt);

    const ignored = runCli(
      ["voz", "pedido", "--dominio", "pessoal", "--texto", "Cancelar o lembrete de beber água."],
      workspace.env,
    );
    assert.match(ignored.stdout, /Não encontrei um lembrete pendente de beber água/);
    assert.equal(listJobsByKind(workspace.dataDir, "lembrete_local")[0]?.state, "pendente");

    const processed = runCli(["servico", "processar"], workspace.env);
    assert.equal(processed.status, 0);
    assert.match(processed.stdout, /"processada": false/);
    assert.equal(listJobsByKind(workspace.dataDir, "lembrete_local")[0]?.state, "pendente");

    const cancelled = runCli(
      ["voz", "pedido", "--dominio", "imex", "--texto", "Cancelar o lembrete de beber água."],
      workspace.env,
    );
    assert.equal(cancelled.status, 0);
    assert.match(cancelled.stdout, /Lembrete cancelado: beber água/);
    assert.equal(listJobsByKind(workspace.dataDir, "lembrete_local")[0]?.state, "cancelada");
  } finally {
    workspace.cleanup();
  }
});

test("o worker da fila não reserva lembrete local", () => {
  const workspace = cliWorkspace();
  try {
    const context = { dataDir: workspace.dataDir, now: () => new Date("2026-11-30T15:00:00.000Z") };
    const reminder = enqueueJob(context, {
      kind: "lembrete_local",
      payload: { domain: "pessoal", texto: "água", fireAt: "2026-11-30T14:00:00.000Z" },
      idempotencyKey: "lembrete-teste",
    });
    const echo = enqueueJob(context, { kind: "eco", payload: { n: 1 }, idempotencyKey: "eco-teste" });
    const claimed = claimNext(context);
    assert.equal(claimed?.id, echo.id);
    assert.equal(listJobsByKind(workspace.dataDir, "lembrete_local").find((job) => job.id === reminder.id)?.state, "pendente");
  } finally {
    workspace.cleanup();
  }
});
