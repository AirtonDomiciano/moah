import assert from "node:assert/strict";
import test from "node:test";
import { AGENDA_UNQUERIED_SPEECH, resolveSpokenAgendaDate } from "../src/application/agenda/agenda-voice.js";
import { emptyDialogue, executeDialogueTurn } from "../src/application/voice/voice-dialogue.js";
import { GOOGLE_CONNECT_SCOPES, writeTokens } from "../src/infrastructure/google/oauth.js";
import type { LlmCompletionRequest, LlmProvider } from "../src/domain/llm.js";
import { cliWorkspace } from "./helpers.js";

const NOW = new Date("2026-12-10T15:00:00.000Z");
const ZONE = "America/Sao_Paulo";

test("hoje segue o relógio mesmo quando a fala cita outro dia", () => {
  const resolved = resolveSpokenAgendaDate("Hoje, 11 de dezembro", ZONE, NOW);
  assert.deepEqual(resolved, { data: "2026-12-10", rotulo: "Hoje" });
  assert.deepEqual(resolveSpokenAgendaDate("10 de dezembro", ZONE, NOW), { data: "2026-12-10", rotulo: "2026-12-10" });
  assert.equal(resolveSpokenAgendaDate("amanhã", ZONE, NOW)?.data, "2026-12-11");
});

test("consulta de agenda continua entre turnos e não afirma horário inventado", async () => {
  const workspace = cliWorkspace();
  writeTokens(workspace.dataDir, "imex", {
    refreshToken: "r",
    accessToken: "token-sintetico",
    expiresAt: "2099-01-01T00:00:00.000Z",
    scope: GOOGLE_CONNECT_SCOPES.join(" "),
    email: "conta-sintetica@example.com",
  });
  const urls: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    const timeMin = new URL(url).searchParams.get("timeMin") ?? "";
    const items = timeMin.startsWith("2026-12-10")
      ? [{ status: "confirmed", summary: "Planejamento sintetico", start: { dateTime: "2026-12-10T12:00:00.000Z" }, hangoutLink: "https://meet.example/segredo" }]
      : [];
    return new Response(JSON.stringify({ items }), { status: 200 });
  };
  const provider: LlmProvider = {
    id: "openai-compatible",
    model: "fixture",
    async complete() {
      return {
        provider: "openai-compatible",
        model: "fixture",
        content: JSON.stringify({ etapas: [{ tipo: "responder", texto: "Você tem reunião com o Yogurt às 15h." }] }),
        toolCalls: [],
      };
    },
  };
  const chunks: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.env.MOAH_DIALOGUE_DIAGNOSTICS = "1";
  process.stderr.write = ((chunk: string | Uint8Array) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: ZONE, now: () => NOW },
    domain: "imex" as const,
    google: { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary" } },
    provider,
    fetchImpl,
  };
  try {
    const asked = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Tenho alguma reunião hoje?" });
    assert.match(asked.speak ?? "", /De qual domínio/);
    assert.equal(asked.speak?.includes("De qual data"), false);
    assert.equal(asked.speak?.includes("Yogurt"), false);
    assert.equal(asked.tool, null);
    assert.equal(asked.dialogo.agendaPendente?.data, "2026-12-10");
    assert.equal(asked.dialogo.agendaPendente?.dominio ?? null, null);
    assert.equal(urls.length, 0);

    const dated = await executeDialogueTurn({ ...base, state: asked.dialogo, text: "Hoje, 10 de dezembro" });
    assert.match(dated.speak ?? "", /De qual domínio/);
    assert.equal(dated.speak?.includes("De qual data"), false);
    assert.equal(dated.dialogo.agendaPendente?.data, "2026-12-10");
    assert.equal(urls.length, 0);

    const listed = await executeDialogueTurn({ ...base, state: dated.dialogo, text: "Da IMEX" });
    assert.match(listed.speak ?? "", /Planejamento sintetico/);
    assert.match(listed.speak ?? "", /09:00|9:00/);
    assert.equal(listed.speak?.includes("Yogurt"), false);
    assert.equal(listed.speak?.includes("15h"), false);
    assert.equal(listed.tool, "consultar_agenda");
    assert.equal(listed.dialogo.agendaPendente?.dominio, "imex");
    assert.equal(urls.length, 1);
    assert.equal(new URL(urls[0] ?? "").searchParams.get("timeMin"), "2026-12-10T03:00:00.000Z");

    const tomorrow = await executeDialogueTurn({ ...base, state: listed.dialogo, text: "amanhã" });
    assert.equal(tomorrow.speak, "Amanhã: não há reuniões.");
    assert.equal(tomorrow.dialogo.agendaPendente?.data, "2026-12-11");
    assert.equal(new URL(urls[1] ?? "").searchParams.get("timeMin"), "2026-12-11T03:00:00.000Z");

    const lines = diagnosticLines(chunks);
    const consulted = lines.filter((line) => line.consultaAgenda === "sim");
    assert.equal(consulted.length, 2);
    assert.equal(consulted[0]?.resultadoAgenda, "ok");
    assert.equal(consulted[0]?.quantidade, 1);
    assert.equal(consulted[1]?.resultadoAgenda, "vazio");
    assert.equal(consulted[1]?.quantidade, 0);
    assert.equal(lines.some((line) => line.consultaAgenda === "nao" && line.resultadoAgenda === "pendente"), true);
    const printed = chunks.join("");
    for (const secret of ["Planejamento sintetico", "Yogurt", "token-sintetico", "conta-sintetica", "meet.example", "googleapis"]) {
      assert.equal(printed.includes(secret), false, secret);
    }
  } finally {
    process.stderr.write = original;
    delete process.env.MOAH_DIALOGUE_DIAGNOSTICS;
    workspace.cleanup();
  }
});

test("outro domínio não consulta nem troca a sessão", async () => {
  const workspace = cliWorkspace();
  let fetches = 0;
  const fetchImpl: typeof fetch = async () => {
    fetches += 1;
    return new Response("{}", { status: 500 });
  };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: ZONE, now: () => NOW },
    domain: "imex" as const,
    google: { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary", pessoal: "primary" } },
    provider: inventingProvider(),
    fetchImpl,
  };
  try {
    const pending = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Tenho reunião hoje?" });
    const denied = await executeDialogueTurn({ ...base, state: pending.dialogo, text: "Da Aluai" });
    assert.match(denied.speak ?? "", /fora da sessão imex/);
    assert.equal(denied.dialogo.agendaPendente?.dominio ?? null, null);
    assert.equal(denied.dialogo.agendaPendente?.data, "2026-12-10");
    assert.equal(fetches, 0);
    const personal = await executeDialogueTurn({
      ...base,
      domain: "pessoal",
      state: emptyDialogue(),
      text: "Tenho reunião hoje da imex",
    });
    assert.match(personal.speak ?? "", /fora da sessão pessoal/);
    assert.equal(fetches, 0);
  } finally {
    workspace.cleanup();
  }
});

test("agenda vazia, conta desconectada e falha de consulta ficam distintas", async () => {
  const workspace = cliWorkspace();
  const google = { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary" } };
  const context = { dataDir: workspace.dataDir, timeZone: ZONE, now: () => NOW };
  try {
    const disconnected = await executeDialogueTurn({
      context,
      domain: "imex",
      google,
      provider: inventingProvider(),
      state: emptyDialogue(),
      text: "Tenho reunião hoje na imex?",
    });
    assert.match(disconnected.speak ?? "", /não está conectada/);
    assert.equal(disconnected.agenda?.resultado, "desconectada");
    assert.equal(disconnected.agenda?.consultou, false);

    writeTokens(workspace.dataDir, "imex", {
      refreshToken: "r",
      accessToken: "token-sintetico",
      expiresAt: "2099-01-01T00:00:00.000Z",
      scope: GOOGLE_CONNECT_SCOPES.join(" "),
      email: "conta-sintetica@example.com",
    });
    const failed = await executeDialogueTurn({
      context,
      domain: "imex",
      google,
      provider: inventingProvider(),
      fetchImpl: async () => {
        throw new Error("rede");
      },
      state: emptyDialogue(),
      text: "Tenho reunião hoje na imex?",
    });
    assert.match(failed.speak ?? "", /Não consegui consultar a agenda/);
    assert.equal(failed.agenda?.resultado, "falha");
    assert.equal(failed.agenda?.consultou, true);
    assert.equal(failed.speak?.includes("Yogurt"), false);

    const empty = await executeDialogueTurn({
      context,
      domain: "imex",
      google,
      provider: inventingProvider(),
      fetchImpl: async () => new Response(JSON.stringify({ items: [] }), { status: 200 }),
      state: emptyDialogue(),
      text: "Tenho reunião hoje na imex?",
    });
    assert.equal(empty.speak, "Hoje: não há reuniões.");
    assert.equal(empty.agenda?.resultado, "vazio");
    assert.equal(empty.agenda?.quantidade, 0);
  } finally {
    workspace.cleanup();
  }
});

test("texto do modelo não vira compromisso quando ninguém consultou a agenda", async () => {
  const workspace = cliWorkspace();
  let fetches = 0;
  try {
    const invented = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: ZONE, now: () => NOW },
      domain: "imex",
      google: { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary" } },
      provider: inventingProvider(),
      fetchImpl: async () => {
        fetches += 1;
        return new Response("{}", { status: 200 });
      },
      state: emptyDialogue(),
      text: "Tudo bem por aqui?",
    });
    assert.equal(invented.speak, AGENDA_UNQUERIED_SPEECH);
    assert.equal(invented.tool, null);
    assert.equal(invented.dialogo.agendaPendente ?? null, null);
    assert.equal(fetches, 0);
  } finally {
    workspace.cleanup();
  }
});

test("objeto de agenda do modelo completa o domínio e a consulta segue a ferramenta", async () => {
  const workspace = cliWorkspace();
  writeTokens(workspace.dataDir, "imex", {
    refreshToken: "r",
    accessToken: "token-sintetico",
    expiresAt: "2099-01-01T00:00:00.000Z",
    scope: GOOGLE_CONNECT_SCOPES.join(" "),
    email: "conta-sintetica@example.com",
  });
  const urls: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    const timeMin = new URL(url).searchParams.get("timeMin") ?? "";
    const items = timeMin.startsWith("2026-12-10")
      ? [{ status: "confirmed", summary: "Planejamento sintetico", start: { dateTime: "2026-12-10T12:00:00.000Z" }, hangoutLink: "https://meet.example/segredo" }]
      : [];
    return new Response(JSON.stringify({ items }), { status: 200 });
  };
  const chunks: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.env.MOAH_DIALOGUE_DIAGNOSTICS = "1";
  process.stderr.write = ((chunk: string | Uint8Array) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: ZONE, now: () => NOW },
    domain: "imex" as const,
    google: { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary" } },
    provider: scriptedAgendaModel(),
    fetchImpl,
  };
  try {
    const asked = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Tenho alguma reunião hoje?" });
    assert.match(asked.speak ?? "", /De qual domínio/);
    assert.equal(asked.dialogo.agendaPendente?.dominio ?? null, null);
    assert.equal(asked.dialogo.agendaPendente?.data, "2026-12-10");
    assert.equal(urls.length, 0);

    const dated = await executeDialogueTurn({ ...base, state: asked.dialogo, text: "Hoje, 10 de dezembro" });
    assert.match(dated.speak ?? "", /De qual domínio/);
    assert.equal(dated.speak?.includes("De qual data"), false);
    assert.equal(dated.dialogo.agendaPendente?.data, "2026-12-10");
    assert.equal(urls.length, 0);

    const listed = await executeDialogueTurn({ ...base, state: dated.dialogo, text: "Mex." });
    assert.match(listed.speak ?? "", /Planejamento sintetico/);
    assert.equal(listed.speak?.includes("Yogurt"), false);
    assert.equal(listed.speak?.includes("15h"), false);
    assert.equal(listed.speak?.includes("falha na conexão"), false);
    assert.equal(listed.tool, "consultar_agenda");
    assert.equal(new URL(urls[0] ?? "").searchParams.get("timeMin"), "2026-12-10T03:00:00.000Z");

    const again = await executeDialogueTurn({ ...base, state: listed.dialogo, text: "Beleza, seria apenas essa?" });
    assert.match(again.speak ?? "", /Planejamento sintetico/);
    assert.equal(again.speak?.includes("Yogurt"), false);
    assert.equal(again.speak?.includes("15h"), false);
    assert.equal(again.tool, "consultar_agenda");
    assert.equal(new URL(urls[1] ?? "").searchParams.get("timeMin"), "2026-12-10T03:00:00.000Z");

    const tomorrow = await executeDialogueTurn({ ...base, state: again.dialogo, text: "amanhã" });
    assert.equal(tomorrow.speak, "Amanhã: não há reuniões.");
    assert.equal(new URL(urls[2] ?? "").searchParams.get("timeMin"), "2026-12-11T03:00:00.000Z");

    const bye = await executeDialogueTurn({ ...base, state: tomorrow.dialogo, text: "Seria só isso. Obrigado." });
    assert.equal(bye.conversa, "encerrada");
    assert.equal(bye.speak, "Até depois.");
    assert.equal(bye.speak?.includes("Yogurt"), false);
    assert.equal(urls.length, 3);

    const lines = diagnosticLines(chunks);
    const consulted = lines.filter((line) => line.consultaAgenda === "sim");
    assert.equal(consulted.length, 3);
    assert.equal(consulted[0]?.resultadoAgenda, "ok");
    assert.equal(consulted[0]?.quantidade, 1);
    assert.equal(consulted[2]?.resultadoAgenda, "vazio");
    assert.equal(lines.some((line) => line.consultaAgenda === "nao" && line.resultadoAgenda === "pendente"), true);
    const printed = chunks.join("");
    for (const secret of ["Planejamento sintetico", "Yogurt", "token-sintetico", "conta-sintetica", "meet.example", "googleapis"]) {
      assert.equal(printed.includes(secret), false, secret);
    }
  } finally {
    process.stderr.write = original;
    delete process.env.MOAH_DIALOGUE_DIAGNOSTICS;
    workspace.cleanup();
  }
});

test("domínio interpretado fora da sessão não consulta", async () => {
  const workspace = cliWorkspace();
  let fetches = 0;
  try {
    const pending = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: ZONE, now: () => NOW },
      domain: "imex",
      google: { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary", aluai: "primary" } },
      provider: scriptedAgendaModel(() => ({ etapas: [{ tipo: "ferramenta", acao: "agenda", valor: { dominio: "aluai", filtro: "hoje" } }] })),
      fetchImpl: async () => {
        fetches += 1;
        return new Response("{}", { status: 500 });
      },
      state: emptyDialogue(),
      text: "Tenho reunião hoje?",
    });
    assert.match(pending.speak ?? "", /De qual domínio/);
    const denied = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: ZONE, now: () => NOW },
      domain: "imex",
      google: { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary", aluai: "primary" } },
      provider: scriptedAgendaModel(() => ({ etapas: [{ tipo: "ferramenta", acao: "agenda", valor: { dominio: "aluai", filtro: "hoje" } }] })),
      fetchImpl: async () => {
        fetches += 1;
        return new Response("{}", { status: 500 });
      },
      state: pending.dialogo,
      text: "Mex.",
    });
    assert.match(denied.speak ?? "", /fora da sessão imex/);
    assert.equal(denied.dialogo.agendaPendente?.dominio ?? null, null);
    assert.equal(denied.dialogo.agendaPendente?.data, "2026-12-10");
    assert.equal(fetches, 0);
  } finally {
    workspace.cleanup();
  }
});

test("relógio não é substituído por uma ferramenta de agenda do modelo", async () => {
  const workspace = cliWorkspace();
  let fetches = 0;
  const state = emptyDialogue();
  state.agendaPendente = { data: "2026-12-10", rotulo: "Hoje", dominio: "imex" };
  try {
    const clock = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: ZONE, now: () => NOW },
      domain: "imex",
      google: { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary" } },
      provider: scriptedAgendaModel(() => ({ etapas: [{ tipo: "ferramenta", acao: "agenda", valor: { dominio: "imex", filtro: "hoje" } }] })),
      fetchImpl: async () => {
        fetches += 1;
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      },
      state,
      text: "Que horas são?",
    });
    assert.match(clock.speak ?? "", /horas/);
    assert.equal(clock.tool, null);
    assert.equal(fetches, 0);
  } finally {
    workspace.cleanup();
  }
});

function scriptedAgendaModel(choose?: (original: string) => unknown): LlmProvider {
  return {
    id: "openai-compatible",
    model: "fixture",
    async complete(request: LlmCompletionRequest) {
      const last = request.messages[request.messages.length - 1]?.content ?? "";
      const payload = JSON.parse(last) as { mensagemOriginal?: string };
      const original = payload.mensagemOriginal ?? "";
      const body = choose ? choose(original) : agendaScript(original);
      return { provider: "openai-compatible", model: "fixture", content: JSON.stringify(body), toolCalls: [] };
    },
  };
}

function agendaScript(original: string): unknown {
  if (original.includes("10 de dezembro")) {
    return { etapas: [{ tipo: "ferramenta", acao: "agenda", valor: { dominio: "imex", agora: "2026-12-11T13:00:00.000Z" } }] };
  }
  if (original.includes("Mex")) {
    return { etapas: [{ tipo: "ferramenta", acao: "agenda", valor: { dominio: "imex", filtro: "hoje" } }] };
  }
  if (original.includes("apenas essa")) {
    return {
      etapas: [
        { tipo: "responder", texto: "Você tem reunião com o Yogurt às 15h." },
        { tipo: "ferramenta", acao: "agenda", valor: { dominioDaSessao: "imex" } },
      ],
    };
  }
  if (original.includes("Obrigado")) {
    return {
      etapas: [
        { tipo: "responder", texto: "Você tem reunião com o Yogurt às 15h." },
        { tipo: "encerrar", texto: "Até depois." },
      ],
    };
  }
  if (/amanh/i.test(original)) {
    return { etapas: [{ tipo: "ferramenta", acao: "agenda", valor: { filtro: "hoje", dominio: "imex" } }] };
  }
  return { etapas: [{ tipo: "ferramenta", acao: "agenda", valor: { dominio: "imex", filtro: "hoje" } }] };
}

function inventingProvider(): LlmProvider {
  return {
    id: "openai-compatible",
    model: "fixture",
    async complete() {
      return {
        provider: "openai-compatible",
        model: "fixture",
        content: JSON.stringify({ etapas: [{ tipo: "responder", texto: "Você tem reunião com o Yogurt às 15h." }] }),
        toolCalls: [],
      };
    },
  };
}

function diagnosticLines(chunks: string[]): Array<Record<string, unknown>> {
  return chunks.join("").split("\n").flatMap((line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) {
      return [];
    }
    try {
      const value = JSON.parse(trimmed) as Record<string, unknown>;
      return value.evento === "dialogo" ? [value] : [];
    } catch {
      return [];
    }
  });
}
