import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  AGENDA_REFRESH_MS,
  AGENDA_RETRY_MS,
  agendaCachePath,
  agendaNoticePhrase,
  settleAgendaNotice,
  syncImexAgendaNotices,
} from "../src/application/agenda/agenda-notices.js";
import { claimNext, enqueueJob, listJobsByKind } from "../src/application/runtime/jobs.js";
import { loadConfig } from "../src/infrastructure/config.js";
import { GOOGLE_CONNECT_SCOPES, writeTokens } from "../src/infrastructure/google/oauth.js";
import { cliWorkspace } from "./helpers.js";

const INICIO = new Date("2026-11-30T12:00:00.000Z");
const DIA = "2026-11-30";

test("a frase usa o tempo restante", () => {
  assert.equal(agendaNoticePhrase("Daily", 10 * 60 * 1000), "Airton, sua reunião Daily começa daqui a 10 minutos.");
  assert.equal(agendaNoticePhrase("Daily", 7 * 60 * 1000), "Airton, sua reunião Daily começa daqui a 7 minutos.");
  assert.equal(agendaNoticePhrase("Daily", 2 * 60 * 1000), "Airton, sua reunião Daily começa daqui a 2 minutos.");
  assert.equal(agendaNoticePhrase("Daily", 30 * 1000), "Airton, sua reunião Daily começa daqui a menos de 1 minuto.");
  assert.equal(agendaNoticePhrase("Daily", 0), null);
});

test("o laço Imex agenda no início, atualiza na hora e não consulta a cada minuto", async () => {
  const workspace = cliWorkspace();
  const chamadas: string[] = [];
  let items = [evento("daily-1", "2026-11-30T15:00:00.000Z", "Daily")];
  try {
    conectar(workspace.dataDir);
    const primeiro = await sincronizar(workspace.dataDir, INICIO, async (url, init) => {
      chamadas.push(String(url));
      assert.equal(init?.method, undefined);
      assert.match(String(url), /\/events\?/);
      return json({ items });
    });
    assert.equal(primeiro.consultou, true);
    assert.equal(primeiro.stale, false);
    assert.equal(primeiro.dia, DIA);
    assert.equal(avisos(workspace.dataDir).length, 4);
    assert.deepEqual(
      avisos(workspace.dataDir)
        .filter((job) => job.payload.modo === "antecedencia")
        .map((job) => Number(job.payload.antecedenciaMinutos))
        .sort((left, right) => left - right),
      [2, 10],
    );
    const cedo = await sincronizar(workspace.dataDir, new Date(INICIO.getTime() + 30 * 60 * 1000), async () => {
      chamadas.push("inesperado");
      return json({ items });
    });
    assert.equal(cedo.consultou, false);
    assert.equal(chamadas.length, 1);
    items = [
      evento("daily-1", "2026-11-30T15:00:00.000Z", "Daily"),
      evento("nova-1", "2026-11-30T18:00:00.000Z", "Planejamento"),
    ];
    const hora = await sincronizar(workspace.dataDir, new Date(INICIO.getTime() + AGENDA_REFRESH_MS + 1000), async () => {
      chamadas.push("hora");
      return json({ items });
    });
    assert.equal(hora.consultou, true);
    assert.equal(chamadas.length, 2);
    assert.equal(avisos(workspace.dataDir).length, 8);
    assert.equal(avisos(workspace.dataDir).filter((job) => job.payload.eventId === "daily-1").length, 4);
  } finally {
    workspace.cleanup();
  }
});

test("alteração, cancelamento, recorrência e reinício não duplicam avisos", async () => {
  const workspace = cliWorkspace();
  let items = [
    evento("serie_1500", "2026-11-30T15:00:00.000Z", "Daily", "serie"),
    evento("serie_1800", "2026-11-30T18:00:00.000Z", "Daily", "serie"),
  ];
  try {
    conectar(workspace.dataDir);
    await sincronizar(workspace.dataDir, INICIO, async () => json({ items }));
    const antes = avisos(workspace.dataDir);
    assert.equal(antes.length, 8);
    assert.equal(new Set(antes.map((job) => job.payload.eventId)).size, 2);
    const deNovo = await sincronizar(workspace.dataDir, INICIO, async () => json({ items }));
    assert.equal(deNovo.consultou, false);
    assert.equal(avisos(workspace.dataDir).length, 8);
    const entregue = antes.find((job) => job.payload.eventId === "serie_1500" && job.payload.antecedenciaMinutos === 10);
    assert.ok(entregue);
    const fechado = settleAgendaNotice({ dataDir: workspace.dataDir, now: () => INICIO }, entregue.id, "entregue", null);
    assert.equal(fechado.changed, true);
    await sincronizar(workspace.dataDir, new Date(INICIO.getTime() + 1000), async () => json({ items }));
    const aposReinicio = listJobsByKind(workspace.dataDir, "aviso_agenda").filter((job) => job.idempotencyKey === entregue.idempotencyKey);
    assert.equal(aposReinicio.length, 1);
    assert.equal(aposReinicio[0]?.state, "concluida");
    items = [
      evento("serie_1500", "2026-11-30T16:00:00.000Z", "Daily", "serie"),
      evento("serie_1800", "2026-11-30T18:00:00.000Z", "Daily", "serie"),
    ];
    await sincronizar(workspace.dataDir, new Date(INICIO.getTime() + AGENDA_REFRESH_MS + 1000), async () => json({ items }));
    const movida = avisos(workspace.dataDir).filter((job) => job.payload.eventId === "serie_1500");
    assert.equal(movida.length, 4);
    assert.equal(movida.every((job) => job.payload.start === "2026-11-30T16:00:00.000Z"), true);
    items = [evento("serie_1800", "2026-11-30T18:00:00.000Z", "Daily", "serie")];
    await sincronizar(workspace.dataDir, new Date(INICIO.getTime() + 2 * AGENDA_REFRESH_MS + 1000), async () => json({ items }));
    assert.equal(avisos(workspace.dataDir).some((job) => job.payload.eventId === "serie_1500"), false);
    assert.equal(avisos(workspace.dataDir).filter((job) => job.payload.eventId === "serie_1800").length, 4);
  } finally {
    workspace.cleanup();
  }
});

test("descoberta tardia emite um aviso e preserva o de 2 minutos quando ainda cabe", async () => {
  const workspace = cliWorkspace();
  try {
    conectar(workspace.dataDir);
    const sete = new Date("2026-11-30T12:00:00.000Z");
    await sincronizar(workspace.dataDir, sete, async () =>
      json({ items: [evento("curta", new Date(sete.getTime() + 7 * 60 * 1000).toISOString())] }),
    );
    const perto = avisos(workspace.dataDir);
    assert.equal(perto.length, 4);
    assert.equal(perto.filter((job) => job.payload.modo === "restante").length, 1);
    assert.equal(perto.filter((job) => job.payload.antecedenciaMinutos === 2).length, 1);
    assert.equal(perto.some((job) => job.payload.antecedenciaMinutos === 10), false);
  } finally {
    workspace.cleanup();
  }
});

test("dentro da janela de 2 minutos preserva o aviso curto, e a reunião já começada ganha o pedido de participação", async () => {
  const workspace = cliWorkspace();
  try {
    conectar(workspace.dataDir);
    const agora = new Date("2026-11-30T12:00:00.000Z");
    await sincronizar(workspace.dataDir, agora, async () =>
      json({ items: [evento("quase", new Date(agora.getTime() + 90 * 1000).toISOString()), evento("passada", new Date(agora.getTime() - 60 * 1000).toISOString()), eventoDia("feriado")] }),
    );
    const pendentes = avisos(workspace.dataDir);
    assert.equal(pendentes.filter((job) => job.payload.eventId === "quase" && job.payload.modo === "restante").length, 1);
    assert.equal(pendentes.some((job) => job.payload.eventId === "passada" && job.payload.modo === "antecedencia"), false);
    assert.equal(pendentes.some((job) => job.payload.eventId === "passada" && job.payload.modo === "inicio"), true);
    assert.equal(pendentes.some((job) => job.payload.eventId === "feriado"), false);
  } finally {
    workspace.cleanup();
  }
});

test("avisos vencidos juntos fecham numa fala e o dia seguinte expira o cache", async () => {
  const workspace = cliWorkspace();
  const inicio = "2026-11-30T15:00:00.000Z";
  try {
    conectar(workspace.dataDir);
    await sincronizar(workspace.dataDir, INICIO, async () => json({ items: [evento("daily-1", inicio)] }));
    const dez = avisos(workspace.dataDir).find((job) => job.payload.antecedenciaMinutos === 10);
    assert.ok(dez);
    const junto = settleAgendaNotice(
      { dataDir: workspace.dataDir, now: () => new Date("2026-11-30T14:59:30.000Z") },
      dez.id,
      "entregue",
      null,
    );
    assert.equal(junto.junto, 1);
    assert.equal(avisos(workspace.dataDir).length, 2);
    const arquivo = agendaCachePath(workspace.dataDir, "imex", DIA);
    assert.equal(fs.existsSync(arquivo), true);
    assert.equal(fs.statSync(arquivo).mode & 0o777, 0o600);
    assert.equal(fs.readFileSync(arquivo, "utf8").includes("token"), false);
    const seguinte = new Date("2026-12-01T03:30:00.000Z");
    await sincronizar(workspace.dataDir, seguinte, async () =>
      json({ items: [evento("amanha", "2026-12-01T15:00:00.000Z", "Amanhã")] }),
    );
    assert.equal(fs.existsSync(arquivo), false);
    assert.equal(fs.existsSync(agendaCachePath(workspace.dataDir, "imex", "2026-12-01")), true);
    assert.equal(avisos(workspace.dataDir).every((job) => job.payload.day === "2026-12-01"), true);
    assert.equal(avisos(workspace.dataDir).some((job) => job.payload.eventId === "daily-1"), false);
  } finally {
    workspace.cleanup();
  }
});

test("falha de rede preserva o cache do dia e não consulta de novo antes do intervalo", async () => {
  const workspace = cliWorkspace();
  let falhar = false;
  let chamadas = 0;
  try {
    conectar(workspace.dataDir);
    const buscar = async () => {
      chamadas += 1;
      if (falhar) {
        throw new Error("rede");
      }
      return json({ items: [evento("daily-1", "2026-11-30T15:00:00.000Z")] });
    };
    await sincronizar(workspace.dataDir, INICIO, buscar);
    falhar = true;
    const depois = new Date(INICIO.getTime() + AGENDA_REFRESH_MS + 1000);
    const queda = await sincronizar(workspace.dataDir, depois, buscar);
    assert.equal(queda.stale, true);
    assert.equal(queda.notificarDesatualizada, true);
    assert.equal(queda.consultou, true);
    const guardado = JSON.parse(fs.readFileSync(agendaCachePath(workspace.dataDir, "imex", DIA), "utf8")) as {
      events: Array<{ id: string }>;
      stale: boolean;
    };
    assert.equal(guardado.stale, true);
    assert.equal(guardado.events[0]?.id, "daily-1");
    assert.equal(avisos(workspace.dataDir).length, 4);
    const cedo = await sincronizar(workspace.dataDir, new Date(depois.getTime() + 60 * 1000), buscar);
    assert.equal(cedo.consultou, false);
    assert.equal(cedo.notificarDesatualizada, false);
    assert.equal(chamadas, 2);
    const retomada = await sincronizar(workspace.dataDir, new Date(depois.getTime() + AGENDA_RETRY_MS + 1000), async () => {
      chamadas += 1;
      falhar = false;
      return json({ items: [evento("daily-1", "2026-11-30T15:00:00.000Z")] });
    });
    assert.equal(retomada.stale, false);
    assert.equal(retomada.atualizada, true);
    assert.equal(avisos(workspace.dataDir).length, 4);
  } finally {
    workspace.cleanup();
  }
});

test("sem cache a falha não fala e outro domínio não mexe nos avisos da Imex", async () => {
  const workspace = cliWorkspace();
  let chamadas = 0;
  try {
    conectar(workspace.dataDir);
    const queda = await sincronizar(workspace.dataDir, INICIO, async () => {
      chamadas += 1;
      throw new Error("rede");
    });
    assert.equal(queda.stale, true);
    assert.equal(queda.notificarDesatualizada, true);
    assert.equal(avisos(workspace.dataDir).length, 0);
    const pessoal = await syncImexAgendaNotices({
      dataDir: workspace.dataDir,
      timeZone: "America/Sao_Paulo",
      now: INICIO,
      domain: "pessoal",
      google: { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary", pessoal: "primary" } },
      avisos: { habilitado: true, antecedenciasMinutos: [10, 2] },
      fetchImpl: async () => {
        chamadas += 1;
        return json({ items: [] });
      },
    });
    assert.equal(pessoal.ativo, false);
    assert.equal(chamadas, 1);
    await sincronizar(workspace.dataDir, new Date(INICIO.getTime() + AGENDA_RETRY_MS + 1000), async () => {
      chamadas += 1;
      return json({ items: [evento("daily-1", "2026-11-30T15:00:00.000Z")] });
    });
    const desligado = await syncImexAgendaNotices({
      dataDir: workspace.dataDir,
      timeZone: "America/Sao_Paulo",
      now: new Date(INICIO.getTime() + 2 * AGENDA_RETRY_MS),
      domain: "imex",
      google: { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary" } },
      avisos: { habilitado: false, antecedenciasMinutos: [15] },
      fetchImpl: async () => {
        chamadas += 1;
        return json({ items: [] });
      },
    });
    assert.equal(desligado.habilitado, false);
    assert.equal(desligado.consultou, false);
    assert.equal(avisos(workspace.dataDir).length, 0);
    assert.equal(chamadas, 2);
  } finally {
    workspace.cleanup();
  }
});

test("a configuração padrão é 10 e 2, e o worker não entrega o aviso", () => {
  const workspace = cliWorkspace();
  try {
    const config = loadConfig(workspace.configDir);
    assert.equal(config.agenda.avisos.habilitado, true);
    assert.deepEqual(config.agenda.avisos.antecedenciasMinutos, [10, 2]);
    fs.writeFileSync(
      path.join(workspace.configDir, "config.json"),
      JSON.stringify({
        timezone: "America/Sao_Paulo",
        agenda: { quietStart: "22:00", quietEnd: "07:00", avisos: { habilitado: false, antecedenciasMinutos: [15, 5] } },
      }),
    );
    assert.deepEqual(loadConfig(workspace.configDir).agenda.avisos, {
      habilitado: false,
      antecedenciasMinutos: [15, 5],
      atrasoMinutos: 5,
      repetirMinutos: 5,
      limiteRepeticoes: 3,
      janelaMinutos: 45,
    });
    assert.throws(() => {
      fs.writeFileSync(
        path.join(workspace.configDir, "config.json"),
        JSON.stringify({
          timezone: "America/Sao_Paulo",
          agenda: { quietStart: "22:00", quietEnd: "07:00", avisos: { antecedenciasMinutos: [10, 10] } },
        }),
      );
      loadConfig(workspace.configDir);
    }, /não repete/);
    const context = { dataDir: workspace.dataDir, now: () => INICIO };
    enqueueJob(context, {
      kind: "aviso_agenda",
      payload: { domain: "imex", fireAt: INICIO.toISOString() },
      idempotencyKey: "aviso-teste",
    });
    enqueueJob(context, { kind: "eco", payload: { n: 1 }, idempotencyKey: "eco-teste" });
    const claimed = claimNext(context);
    assert.equal(claimed?.kind, "eco");
    assert.equal(listJobsByKind(workspace.dataDir, "aviso_agenda")[0]?.state, "pendente");
  } finally {
    workspace.cleanup();
  }
});

function avisos(dataDir: string) {
  return listJobsByKind(dataDir, "aviso_agenda").filter((job) => job.state === "pendente");
}

function conectar(dataDir: string): void {
  writeTokens(dataDir, "imex", {
    refreshToken: "refresh-imex",
    accessToken: "token-imex",
    expiresAt: "2099-01-01T00:00:00.000Z",
    scope: GOOGLE_CONNECT_SCOPES.join(" "),
    email: "imex@example.com",
  });
}

function sincronizar(dataDir: string, now: Date, fetchImpl: typeof fetch) {
  return syncImexAgendaNotices({
    dataDir,
    timeZone: "America/Sao_Paulo",
    now,
    domain: "imex",
    google: { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary" } },
    avisos: { habilitado: true, antecedenciasMinutos: [10, 2] },
    fetchImpl,
  });
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

function evento(id: string, start: string, summary = "Daily", recurringEventId?: string) {
  return { id, status: "confirmed", summary, recurringEventId, start: { dateTime: start } };
}

function eventoDia(id: string) {
  return { id, status: "confirmed", summary: "Feriado", start: { date: "2026-11-30" } };
}
