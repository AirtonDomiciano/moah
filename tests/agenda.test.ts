import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { answerAgendaQuestion, resolveAgendaDate, speakAgenda } from "../src/application/agenda/agenda-voice.js";
import { civilDayUtcRange } from "../src/application/agenda/agenda-time.js";
import {
  authorizationUrl,
  createPkce,
  describeGoogleAccounts,
  fetchAccountEmail,
  legacyTokenPath,
  readTokens,
  saveAuthorizedAccount,
  tokenPath,
  writeTokens,
  GOOGLE_CONNECT_SCOPES,
} from "../src/infrastructure/google/oauth.js";
import { agendaApiDisabledSpeech, listEvents } from "../src/infrastructure/google/calendar.js";
import { loadConfig } from "../src/infrastructure/config.js";
import { cliWorkspace } from "./helpers.js";

test("hoje e amanhã viram data civil sem inventar evento", () => {
  const now = new Date("2026-11-25T15:00:00.000Z");
  const today = resolveAgendaDate("Moah, quais são minhas reuniões hoje?", "America/Sao_Paulo", now);
  assert.deepEqual(today, { kind: "date", data: "2026-11-25", label: "Hoje" });
  const tomorrow = resolveAgendaDate("o que tenho na agenda amanhã", "America/Sao_Paulo", now);
  assert.equal(tomorrow.kind, "date");
  if (tomorrow.kind === "date") {
    assert.equal(tomorrow.data, "2026-11-26");
  }
  assert.equal(resolveAgendaDate("que horas são", "America/Sao_Paulo", now).kind, "no");
  assert.equal(resolveAgendaDate("quais são minhas reuniões", "America/Sao_Paulo", now).kind, "ask");
});

test("o dia civil de São Paulo vira intervalo UTC", () => {
  const range = civilDayUtcRange("2026-11-25", "America/Sao_Paulo");
  assert.equal(range.timeMin, "2026-11-25T03:00:00.000Z");
  assert.equal(range.timeMax, "2026-11-26T03:00:00.000Z");
});

test("a fala distingue agenda vazia e só usa títulos da resposta", () => {
  assert.equal(speakAgenda("Hoje", []), "Hoje: não há reuniões.");
  assert.equal(
    speakAgenda("Hoje", [{ title: "Planejamento", when: "9:00", allDay: false }]),
    "Hoje: 9:00, Planejamento.",
  );
});

test("sem conta, com falha e com eventos a voz não inventa", async () => {
  const workspace = cliWorkspace();
  const context = {
    dataDir: workspace.dataDir,
    timeZone: "America/Sao_Paulo",
    now: () => new Date("2026-11-25T15:00:00.000Z"),
  };
  const google = { clientId: "cliente", clientSecret: null, calendarios: { pessoal: "primary" as const } };
  try {
    const disconnected = await answerAgendaQuestion({
      context,
      domain: "pessoal",
      text: "quais são minhas reuniões hoje",
      google,
      provider: null,
    });
    assert.match(disconnected?.speak ?? "", /não está conectada/);
    writeTokens(workspace.dataDir, "pessoal", {
      refreshToken: "r",
      accessToken: "a",
      expiresAt: "2099-01-01T00:00:00.000Z",
      scope: GOOGLE_CONNECT_SCOPES.join(" "),
      email: "pessoa@example.com",
    });
    const failed = await answerAgendaQuestion({
      context,
      domain: "pessoal",
      text: "quais são minhas reuniões hoje",
      google,
      provider: null,
      fetchImpl: async () => {
        throw new Error("rede");
      },
    });
    assert.match(failed?.speak ?? "", /Não consegui consultar a agenda/);
    const listed = await answerAgendaQuestion({
      context,
      domain: "pessoal",
      text: "quais são minhas reuniões hoje",
      google,
      provider: null,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            items: [{ status: "confirmed", summary: "Planejamento", start: { dateTime: "2026-11-25T12:00:00.000Z" } }],
          }),
          { status: 200 },
        ),
    });
    assert.match(listed?.speak ?? "", /Planejamento/);
    assert.equal(listed?.speak?.includes("invent"), false);
    const other = await answerAgendaQuestion({
      context,
      domain: "imex",
      text: "quais são minhas reuniões hoje",
      google,
      provider: null,
    });
    assert.match(other?.speak ?? "", /domínio/);
  } finally {
    workspace.cleanup();
  }
});

test("o token da Imex fica fora do repositório e o arquivo antigo permanece sem vínculo", () => {
  const workspace = cliWorkspace();
  try {
    const legacy = legacyTokenPath(workspace.dataDir);
    fs.mkdirSync(path.dirname(legacy), { recursive: true });
    fs.writeFileSync(legacy, `${JSON.stringify({ refreshToken: "antigo", accessToken: "antigo", expiresAt: "2099-01-01T00:00:00.000Z", scope: "https://www.googleapis.com/auth/calendar.events.readonly" })}\n`);
    writeTokens(workspace.dataDir, "imex", {
      refreshToken: "segredo",
      accessToken: "segredo",
      expiresAt: "2099-01-01T00:00:00.000Z",
      scope: GOOGLE_CONNECT_SCOPES.join(" "),
      email: "imex@example.com",
    });
    const file = tokenPath(workspace.dataDir, "imex");
    assert.equal(file.includes(`${workspace.dataDir}/contas/google/imex.json`), true);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(readTokens(workspace.dataDir, "imex")?.email, "imex@example.com");
    assert.equal(readTokens(workspace.dataDir, "pessoal"), null);
    assert.equal(fs.readFileSync(legacy, "utf8").includes("antigo"), true);
    const report = describeGoogleAccounts(workspace.dataDir);
    assert.equal(report.imex.conectada, true);
    assert.equal(report.imex.email, "imex@example.com");
    assert.equal(report.pessoal.conectada, false);
    assert.equal(report.legado.presente, true);
    assert.equal(report.legado.vinculado, false);
  } finally {
    workspace.cleanup();
  }
});

test("a URL de conexão pede só leitura e PKCE", () => {
  const pkce = createPkce();
  assert.equal(pkce.verifier.length >= 43, true);
  const url = new URL(
    authorizationUrl({
      clientId: "cliente",
      redirectUri: "http://127.0.0.1:9",
      challenge: pkce.challenge,
      state: "estado",
    }),
  );
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("scope"), GOOGLE_CONNECT_SCOPES.join(" "));
  assert.equal(url.searchParams.get("prompt"), "select_account consent");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("redirect_uri"), "http://127.0.0.1:9");
});

test("a lista ignora evento cancelado", async () => {
  const events = await listEvents(
    {
      accessToken: "a",
      calendarId: "primary",
      timeMin: "2026-11-25T03:00:00.000Z",
      timeMax: "2026-11-26T03:00:00.000Z",
      timeZone: "America/Sao_Paulo",
    },
    async () =>
      new Response(
        JSON.stringify({
          items: [
            { status: "cancelled", summary: "Não mostrar", start: { dateTime: "2026-11-25T12:00:00.000Z" } },
            { status: "confirmed", summary: "1:1", start: { date: "2026-11-25" } },
          ],
        }),
        { status: 200 },
      ),
  );
  assert.deepEqual(events, [
    { id: "", title: "1:1", when: "o dia inteiro", allDay: true, start: null, end: null, link: null, meetCode: null, declined: false },
  ]);
});

test("a consulta Imex usa só o token vinculado a esse domínio", async () => {
  const workspace = cliWorkspace();
  const context = {
    dataDir: workspace.dataDir,
    timeZone: "America/Sao_Paulo",
    now: () => new Date("2026-11-25T15:00:00.000Z"),
  };
  const google = {
    clientId: "cliente",
    clientSecret: null,
    calendarios: { imex: "primary", pessoal: "primary" },
  };
  try {
    writeTokens(workspace.dataDir, "pessoal", {
      refreshToken: "refresh-pessoal",
      accessToken: "token-pessoal",
      expiresAt: "2099-01-01T00:00:00.000Z",
      scope: GOOGLE_CONNECT_SCOPES.join(" "),
      email: "pessoa@example.com",
    });
    let called = false;
    const blocked = await answerAgendaQuestion({
      context,
      domain: "imex",
      text: "quais são minhas reuniões hoje",
      google,
      provider: null,
      fetchImpl: async () => {
        called = true;
        return new Response("{}", { status: 200 });
      },
    });
    assert.equal(called, false);
    assert.match(blocked?.speak ?? "", /não está conectada/);

    writeTokens(workspace.dataDir, "imex", {
      refreshToken: "refresh-imex",
      accessToken: "token-imex",
      expiresAt: "2099-01-01T00:00:00.000Z",
      scope: GOOGLE_CONNECT_SCOPES.join(" "),
      email: "imex@example.com",
    });
    let authorization = "";
    const listed = await answerAgendaQuestion({
      context,
      domain: "imex",
      text: "quais são minhas reuniões hoje",
      google,
      provider: null,
      fetchImpl: async (_url, init) => {
        authorization = String((init?.headers as { authorization?: string } | undefined)?.authorization ?? "");
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      },
    });
    assert.equal(authorization, "Bearer token-imex");
    assert.equal(listed?.speak, "Hoje: não há reuniões.");
  } finally {
    workspace.cleanup();
  }
});

test("o vínculo da Imex guarda o endereço devolvido pela Google e recusa a conta pessoal", async () => {
  const workspace = cliWorkspace();
  try {
    const legacy = legacyTokenPath(workspace.dataDir);
    fs.mkdirSync(path.dirname(legacy), { recursive: true });
    fs.writeFileSync(legacy, "{\"refreshToken\":\"antigo\"}\n");
    await assert.rejects(
      () => saveAuthorizedAccount(workspace.dataDir, "pessoal", { access_token: "a", refresh_token: "r" }),
      /pessoal/,
    );
    assert.equal(fs.existsSync(tokenPath(workspace.dataDir, "pessoal")), false);
    const email = await saveAuthorizedAccount(
      workspace.dataDir,
      "imex",
      {
        access_token: "acesso",
        refresh_token: "renovacao",
        expires_in: 10,
        scope: GOOGLE_CONNECT_SCOPES.join(" "),
      },
      async () => new Response(JSON.stringify({ email: "conta.imex@example.com", verified_email: true }), { status: 200 }),
      new Date("2026-11-27T18:00:00.000Z"),
    );
    assert.equal(email, "conta.imex@example.com");
    assert.equal(readTokens(workspace.dataDir, "imex")?.email, "conta.imex@example.com");
    assert.equal(fs.readFileSync(legacy, "utf8").includes("antigo"), true);
    await assert.rejects(
      () => fetchAccountEmail("acesso", async () => new Response("{}", { status: 403 })),
      /endereço/,
    );
  } finally {
    workspace.cleanup();
  }
});

test("a omissão do calendário Imex usa primary da conta desse domínio", () => {
  const workspace = cliWorkspace();
  try {
    fs.writeFileSync(
      path.join(workspace.configDir, "config.json"),
      JSON.stringify({ timezone: "America/Sao_Paulo", google: { calendarios: { pessoal: "primary" } } }),
    );
    const config = loadConfig(workspace.configDir);
    assert.equal(config.google.calendarios.imex, "primary");
    assert.equal(config.google.calendarios.pessoal, "primary");
    assert.equal(config.timezone, "America/Sao_Paulo");
  } finally {
    workspace.cleanup();
  }
});

test("a lista percorre as páginas e junta horário com dia inteiro", async () => {
  const urls: string[] = [];
  const events = await listEvents(
    {
      accessToken: "a",
      calendarId: "primary",
      timeMin: "2026-11-25T03:00:00.000Z",
      timeMax: "2026-11-26T03:00:00.000Z",
      timeZone: "America/Sao_Paulo",
    },
    async (url) => {
      urls.push(String(url));
      if (!String(url).includes("pageToken")) {
        return new Response(
          JSON.stringify({
            nextPageToken: "proxima",
            items: [{ status: "confirmed", summary: "Planejamento", start: { dateTime: "2026-11-25T12:00:00.000Z" } }],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          items: [{ status: "confirmed", summary: "Feriado", start: { date: "2026-11-25" } }],
        }),
        { status: 200 },
      );
    },
  );
  assert.equal(urls.length, 2);
  assert.match(urls[1] ?? "", /pageToken=proxima/);
  assert.deepEqual(events, [
    {
      id: "",
      title: "Planejamento",
      when: "9:00",
      allDay: false,
      start: "2026-11-25T12:00:00.000Z",
      end: null,
      link: null,
      meetCode: null,
      declined: false,
    },
    {
      id: "",
      title: "Feriado",
      when: "o dia inteiro",
      allDay: true,
      start: null,
      end: null,
      link: null,
      meetCode: null,
      declined: false,
    },
  ]);
});

test("amanhã, agenda vazia e falhas de consulta ficam distintas", async () => {
  const workspace = cliWorkspace();
  const context = {
    dataDir: workspace.dataDir,
    timeZone: "America/Sao_Paulo",
    now: () => new Date("2026-11-25T15:00:00.000Z"),
  };
  const google = { clientId: "cliente", clientSecret: null, calendarios: { imex: "primary" } };
  writeTokens(workspace.dataDir, "imex", {
    refreshToken: "r",
    accessToken: "token-imex",
    expiresAt: "2099-01-01T00:00:00.000Z",
    scope: GOOGLE_CONNECT_SCOPES.join(" "),
    email: "imex@example.com",
  });
  const ask = async (text: string, fetchImpl: typeof fetch) =>
    answerAgendaQuestion({ context, domain: "imex", text, google, provider: null, fetchImpl });
  try {
    let timeMin = "";
    const empty = await ask("quais são minhas reuniões amanhã", async (url) => {
      timeMin = new URL(String(url)).searchParams.get("timeMin") ?? "";
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    assert.equal(timeMin, "2026-11-26T03:00:00.000Z");
    assert.equal(empty?.status, "ok");
    assert.equal(empty?.speak, "Amanhã: não há reuniões.");

    const offline = await ask("quais são minhas reuniões hoje", async () => {
      throw new Error("rede");
    });
    assert.match(offline?.speak ?? "", /Não consegui consultar a agenda/);
    assert.equal(offline?.speak?.includes("não há reuniões"), false);

    const denied = await ask(
      "quais são minhas reuniões hoje",
      async () => new Response(JSON.stringify({ error: { errors: [{ reason: "insufficientPermissions" }] } }), { status: 403 }),
    );
    assert.match(denied?.speak ?? "", /não autorizou/);
    assert.equal(denied?.speak?.includes("não há reuniões"), false);

    const disabled = await ask(
      "quais são minhas reuniões hoje",
      async () =>
        new Response(
          JSON.stringify({
            error: {
              message: "Enable it by visiting https://console.developers.google.com/apis/api/calendar-json.googleapis.com/overview?project=1",
              errors: [{ reason: "accessNotConfigured" }],
            },
          }),
          { status: 403 },
        ),
    );
    assert.equal(
      disabled?.speak,
      agendaApiDisabledSpeech("https://console.developers.google.com/apis/api/calendar-json.googleapis.com/overview?project=1"),
    );
    assert.equal(disabled?.speak?.includes("não há reuniões"), false);
  } finally {
    workspace.cleanup();
  }
});
