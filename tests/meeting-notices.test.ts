import assert from "node:assert/strict";
import test from "node:test";
import { claimDueAgendaNotice, settleAgendaNotice, syncImexAgendaNotices } from "../src/application/agenda/agenda-notices.js";
import { listJobsByKind } from "../src/application/runtime/jobs.js";
import {
  applyMeetingReply,
  findOccurrence,
  readOccurrences,
  recordMeetSignal,
  speechForNotice,
  validateSignalMessage,
} from "../src/application/agenda/meeting-followup.js";
import { handleVoiceRequest } from "../src/application/voice/voice-request.js";
import { GOOGLE_CONNECT_SCOPES, writeTokens } from "../src/infrastructure/google/oauth.js";
import { cliWorkspace } from "./helpers.js";

const CEDO = new Date("2026-11-30T12:00:00.000Z");
const DEZ = new Date("2026-11-30T14:50:00.000Z");
const COMECO = "2026-11-30T15:00:00.000Z";

test("os avisos de antes, do início e dos 5 minutos saem nos horários previstos", async () => {
  const workspace = cliWorkspace();
  try {
    conectar(workspace.dataDir);
    await sincronizar(workspace.dataDir, CEDO, [evento("daily", COMECO, "Daily")]);
    const pendentes = avisos(workspace.dataDir);
    const porModo = Object.fromEntries(pendentes.map((job) => [String(job.payload.modo), String(job.payload.fireAt)]));
    assert.equal(
      pendentes
        .filter((job) => job.payload.modo === "antecedencia")
        .map((job) => job.payload.fireAt)
        .sort()
        .join(","),
      "2026-11-30T14:50:00.000Z,2026-11-30T14:58:00.000Z",
    );
    assert.equal(porModo.inicio, COMECO);
    assert.equal(porModo.atraso, "2026-11-30T15:05:00.000Z");
    const dez = pendentes.find((job) => job.payload.antecedenciaMinutos === 10);
    assert.ok(dez);
    const frase = speechForNotice(dez.payload, DEZ);
    assert.equal(frase, "Airton, sua reunião Daily começa daqui a 10 minutos, às 12:00.");
    const noInicio = speechForNotice(
      { ...dez.payload, modo: "inicio", when: "12:00" },
      new Date(COMECO),
    );
    assert.equal(noInicio, "Airton, sua reunião Daily das 12:00 começou. Você vai participar?");
    const cinco = speechForNotice(
      { ...dez.payload, modo: "atraso", when: "12:00" },
      new Date("2026-11-30T15:05:00.000Z"),
    );
    assert.equal(cinco, "Airton, a reunião Daily das 12:00 começou há 5 minutos. Você já entrou?");
  } finally {
    workspace.cleanup();
  }
});

test("adiar 5 minutos e adiar o tempo informado não marcam participação", async () => {
  const workspace = cliWorkspace();
  try {
    conectar(workspace.dataDir);
    await sincronizar(workspace.dataDir, new Date(COMECO), [evento("daily", COMECO, "Daily")]);
    const agora = new Date(COMECO);
    const curto = applyMeetingReply(workspace.dataDir, "MOAH, já vou entrar", agora, 15);
    assert.equal(curto?.speak, "Vou avisar de novo daqui a 5 minutos.");
    const ocorrencia = findOccurrence(workspace.dataDir, "daily", COMECO);
    assert.equal(ocorrencia?.participation, "desconhecida");
    assert.equal(ocorrencia?.avisoConfirmado, true);
    assert.equal(ocorrencia?.adiadoAte, "2026-11-30T15:05:00.000Z");
    const pedido = handleVoiceRequest(
      { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-11-30T15:05:00.000Z") },
      "imex",
      "me lembra daqui a 12 minutos",
    );
    assert.equal(pedido.speak, "Vou avisar de novo daqui a 12 minutos.");
    assert.equal(findOccurrence(workspace.dataDir, "daily", COMECO)?.participation, "desconhecida");
    assert.equal(findOccurrence(workspace.dataDir, "daily", COMECO)?.adiadoAte, "2026-11-30T15:17:00.000Z");
  } finally {
    workspace.cleanup();
  }
});

test("encerrar e já entrei fecham só a ocorrência atual", async () => {
  const workspace = cliWorkspace();
  try {
    conectar(workspace.dataDir);
    await sincronizar(workspace.dataDir, CEDO, [
      evento("hoje", COMECO, "Daily"),
      evento("amanha-id", "2026-11-30T18:00:00.000Z", "Daily"),
    ]);
    const agora = new Date(COMECO);
    const fechou = applyMeetingReply(workspace.dataDir, "já entrei", agora, 15);
    assert.match(fechou?.speak ?? "", /entrou/);
    assert.equal(findOccurrence(workspace.dataDir, "hoje", COMECO)?.participation, "confirmada");
    assert.equal(findOccurrence(workspace.dataDir, "hoje", COMECO)?.avisosEncerrados, true);
    assert.equal(findOccurrence(workspace.dataDir, "amanha-id", "2026-11-30T18:00:00.000Z")?.avisosEncerrados, false);
    assert.equal(avisos(workspace.dataDir).some((job) => job.payload.eventId === "hoje"), false);
    assert.equal(avisos(workspace.dataDir).some((job) => job.payload.eventId === "amanha-id"), true);
    const segunda = cliWorkspace();
    try {
      conectar(segunda.dataDir);
      await sincronizar(segunda.dataDir, CEDO, [evento("hoje", COMECO, "Daily"), evento("outra", COMECO, "Planejamento")]);
      const ambiguo = applyMeetingReply(segunda.dataDir, "encerra os avisos dessa reunião", new Date(COMECO), 15);
      assert.equal(ambiguo?.ambiguous, true);
      assert.equal(readOccurrences(segunda.dataDir).every((item) => item.avisosEncerrados === false), true);
      const nomeada = applyMeetingReply(segunda.dataDir, "encerra os avisos da Daily", new Date(COMECO), 15);
      assert.equal(nomeada?.speak, "Encerrei os avisos desta reunião.");
      assert.equal(findOccurrence(segunda.dataDir, "hoje", COMECO)?.participation, "desconhecida");
      assert.equal(findOccurrence(segunda.dataDir, "hoje", COMECO)?.avisosEncerrados, true);
      assert.equal(findOccurrence(segunda.dataDir, "outra", COMECO)?.avisosEncerrados, false);
    } finally {
      segunda.cleanup();
    }
  } finally {
    workspace.cleanup();
  }
});

test("chamada detectada encerra; preparação e sinal ausente continuam desconhecidos", async () => {
  const workspace = cliWorkspace();
  try {
    conectar(workspace.dataDir);
    const link = "https://meet.google.com/abc-defg-hij";
    await sincronizar(workspace.dataDir, new Date(COMECO), [evento("daily", COMECO, "Daily", link)]);
    const preparacao = recordMeetSignal(
      workspace.dataDir,
      { codigo: "abc-defg-hij", estado: "preparacao", instante: COMECO },
      new Date(COMECO),
    );
    assert.equal(preparacao.encerrado, false);
    assert.equal(preparacao.participacao, "desconhecida");
    assert.equal(findOccurrence(workspace.dataDir, "daily", COMECO)?.participation, "desconhecida");
    const chamada = recordMeetSignal(
      workspace.dataDir,
      { codigo: "abc-defg-hij", estado: "chamada", instante: new Date(Date.parse(COMECO) + 1000).toISOString() },
      new Date(Date.parse(COMECO) + 1000),
    );
    assert.equal(chamada.encerrado, true);
    assert.equal(chamada.participacao, "confirmada");
    assert.equal(avisos(workspace.dataDir).some((job) => job.payload.eventId === "daily"), false);
    const outra = cliWorkspace();
    try {
      conectar(outra.dataDir);
      await sincronizar(outra.dataDir, new Date(COMECO), [evento("daily", COMECO, "Daily", link)]);
      const semProva = recordMeetSignal(
        outra.dataDir,
        { codigo: "zzz-zzzz-zzz", estado: "chamada", instante: COMECO },
        new Date(COMECO),
      );
      assert.equal(semProva.motivo, "sem_ocorrencia");
      assert.equal(semProva.participacao, "desconhecida");
      assert.equal(findOccurrence(outra.dataDir, "daily", COMECO)?.participation, "desconhecida");
      assert.equal(validateSignalMessage({ versao: 1, origem: "meet-participacao", codigo: "abc-defg-hij", estado: "chamada", instante: COMECO, audio: "nao" }, new Date(COMECO)), null);
    } finally {
      outra.cleanup();
    }
  } finally {
    workspace.cleanup();
  }
});

test("reinício não duplica aviso entregue e não despeja reunião já terminada", async () => {
  const workspace = cliWorkspace();
  try {
    conectar(workspace.dataDir);
    await sincronizar(workspace.dataDir, CEDO, [evento("daily", COMECO, "Daily")]);
    const dez = avisos(workspace.dataDir).find((job) => job.payload.antecedenciaMinutos === 10);
    assert.ok(dez);
    settleAgendaNotice({ dataDir: workspace.dataDir, now: () => CEDO }, dez.id, "entregue", null);
    await sincronizar(workspace.dataDir, new Date(CEDO.getTime() + 1000), [evento("daily", COMECO, "Daily")]);
    const repetido = listJobsByKind(workspace.dataDir, "aviso_agenda").filter((job) => job.idempotencyKey === dez.idempotencyKey);
    assert.equal(repetido.length, 1);
    assert.equal(repetido[0]?.state, "concluida");
    const fim = "2026-11-30T15:20:00.000Z";
    await sincronizar(workspace.dataDir, new Date("2026-11-30T16:00:00.000Z"), [evento("daily", COMECO, "Daily", null, fim)]);
    assert.equal(avisos(workspace.dataDir).some((job) => job.payload.eventId === "daily"), false);
    assert.equal(findOccurrence(workspace.dataDir, "daily", COMECO)?.participation, "desconhecida");
  } finally {
    workspace.cleanup();
  }
});

test("mudança de horário e cancelamento recriam ou retiram os avisos, e convite recusado não avisa", async () => {
  const workspace = cliWorkspace();
  try {
    conectar(workspace.dataDir);
    await sincronizar(workspace.dataDir, CEDO, [evento("daily", COMECO, "Daily")]);
    const novo = "2026-11-30T16:00:00.000Z";
    await sincronizar(workspace.dataDir, new Date(CEDO.getTime() + 60 * 60 * 1000 + 1000), [evento("daily", novo, "Daily")]);
    assert.equal(avisos(workspace.dataDir).every((job) => job.payload.start === novo), true);
    assert.equal(findOccurrence(workspace.dataDir, "daily", COMECO)?.motivo, "horario_alterado");
    assert.equal(findOccurrence(workspace.dataDir, "daily", novo)?.avisosEncerrados, false);
    await sincronizar(workspace.dataDir, new Date(CEDO.getTime() + 2 * 60 * 60 * 1000 + 1000), []);
    assert.equal(avisos(workspace.dataDir).length, 0);
    assert.equal(findOccurrence(workspace.dataDir, "daily", novo)?.motivo, "cancelada");
    const recusada = cliWorkspace();
    try {
      conectar(recusada.dataDir);
      await sincronizar(recusada.dataDir, CEDO, [evento("daily", COMECO, "Daily", null, null, true)]);
      assert.equal(avisos(recusada.dataDir).length, 0);
      assert.equal(findOccurrence(recusada.dataDir, "daily", COMECO)?.participation, "desconhecida");
      assert.equal(findOccurrence(recusada.dataDir, "daily", COMECO)?.motivo, "convite_recusado");
    } finally {
      recusada.cleanup();
    }
  } finally {
    workspace.cleanup();
  }
});

test("dois processos não reservam o mesmo aviso", async () => {
  const workspace = cliWorkspace();
  try {
    conectar(workspace.dataDir);
    await sincronizar(workspace.dataDir, CEDO, [evento("daily", COMECO, "Daily")]);
    const agora = () => DEZ;
    const primeiro = claimDueAgendaNotice({ dataDir: workspace.dataDir, now: agora });
    const segundo = claimDueAgendaNotice({ dataDir: workspace.dataDir, now: agora });
    assert.ok(primeiro);
    assert.equal(segundo, null);
  } finally {
    workspace.cleanup();
  }
});

test("não vou participar encerra os avisos e não confirma entrada", async () => {
  const workspace = cliWorkspace();
  try {
    conectar(workspace.dataDir);
    await sincronizar(workspace.dataDir, new Date(COMECO), [evento("daily", COMECO, "Daily")]);
    const resposta = handleVoiceRequest(
      { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date(COMECO) },
      "imex",
      "não vou participar hoje",
    );
    assert.equal(resposta.speak, "Encerrei os avisos desta reunião.");
    const ocorrencia = findOccurrence(workspace.dataDir, "daily", COMECO);
    assert.equal(ocorrencia?.participation, "recusada");
    assert.equal(ocorrencia?.avisosEncerrados, true);
    assert.notEqual(ocorrencia?.participation, "confirmada");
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

function sincronizar(dataDir: string, now: Date, items: unknown[]) {
  return syncImexAgendaNotices({
    dataDir,
    timeZone: "America/Sao_Paulo",
    now,
    domain: "imex",
    google: { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary" } },
    avisos: {
      habilitado: true,
      antecedenciasMinutos: [10, 2],
      atrasoMinutos: 5,
      repetirMinutos: 5,
      limiteRepeticoes: 3,
      janelaMinutos: 45,
    },
    fetchImpl: async () => new Response(JSON.stringify({ items }), { status: 200 }),
  });
}

function evento(id: string, start: string, summary: string, link: string | null = null, end: string | null = null, declined = false) {
  return {
    id,
    status: "confirmed",
    summary,
    hangoutLink: link,
    start: { dateTime: start },
    end: end ? { dateTime: end } : { dateTime: new Date(Date.parse(start) + 30 * 60 * 1000).toISOString() },
    attendees: declined ? [{ self: true, responseStatus: "declined" }] : [{ self: true, responseStatus: "accepted" }],
  };
}
