import assert from "node:assert/strict";
import test from "node:test";
import { answerSpokenRequest } from "../src/application/agenda/day-routine.js";
import { GOOGLE_CONNECT_SCOPES, writeTokens } from "../src/infrastructure/google/oauth.js";
import { cliWorkspace, runCli } from "./helpers.js";

const NOW = new Date("2026-11-30T15:00:00.000Z");

test("como está meu dia reúne agenda, pendências e checkpoint do domínio", async () => {
  const workspace = cliWorkspace();
  const context = { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => NOW };
  const google = {
    clientId: "cliente",
    clientSecret: null,
    calendarios: { imex: "primary", pessoal: "primary" },
  };
  try {
    registerSamples(workspace.env);
    writeTokens(workspace.dataDir, "pessoal", tokens("token-pessoal", "pessoa@example.com"));
    writeTokens(workspace.dataDir, "imex", tokens("token-imex", "imex@example.com"));
    let authorization = "";
    const result = await answerSpokenRequest({
      context,
      domain: "imex",
      text: "Como está meu dia?",
      google,
      provider: null,
      fetchImpl: async (_url, init) => {
        authorization = String((init?.headers as { authorization?: string } | undefined)?.authorization ?? "");
        return new Response(
          JSON.stringify({
            items: [{ status: "confirmed", summary: "Planejamento sintético", start: { dateTime: "2026-11-30T12:00:00.000Z" } }],
          }),
          { status: 200 },
        );
      },
    });
    assert.equal(result.status, "ok");
    assert.equal(result.tool, null);
    assert.equal(authorization, "Bearer token-imex");
    assert.deepEqual(result.fontes, { agenda: "ok", pendencias: "ok", checkpoint: "ok" });
    const speak = result.speak ?? "";
    assert.match(speak, /Planejamento sintético/);
    assert.match(speak, /Mapear o fluxo sintético/);
    assert.match(speak, /Revisar o contrato sintético/);
    assert.match(speak, /No projeto review: Checkpoint sintético do review/);
    assert.match(speak, /seguir o teste/);
    assert.doesNotMatch(speak, /Parada norte sintética/);
    assert.doesNotMatch(speak, /Pendência pessoal sintética/);
    assert.doesNotMatch(speak, /Checkpoint pessoal sintético/);
    assert.doesNotMatch(speak, /Pendência aluai sintética/);
    assert.doesNotMatch(speak, /Checkpoint aluai sintético/);
    assert.doesNotMatch(speak, /prioridade|decisão|decisao|participe|participa/i);
    assert.doesNotMatch(speak, /act_|reu_/);

    const onlyAgenda = await answerSpokenRequest({
      context,
      domain: "imex",
      text: "quais são minhas reuniões hoje",
      google,
      provider: null,
      fetchImpl: async () => new Response(JSON.stringify({ items: [] }), { status: 200 }),
    });
    assert.equal(onlyAgenda.speak, "Hoje: não há reuniões.");
    assert.equal(onlyAgenda.fontes, undefined);

    const mixed = await answerSpokenRequest({
      context,
      domain: "imex",
      text: "quais são as pendências e onde paramos",
      google,
      provider: null,
    });
    assert.equal(mixed.status, "unavailable");
    assert.match(mixed.terminal, /mistura assuntos/);
    assert.doesNotMatch(mixed.speak ?? "", /Mapear o fluxo sintético/);
  } finally {
    workspace.cleanup();
  }
});

test("agenda indisponível não impede pendências e checkpoint", async () => {
  const workspace = cliWorkspace();
  const context = { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => NOW };
  const google = {
    clientId: "cliente",
    clientSecret: null,
    calendarios: { imex: "primary" },
  };
  try {
    registerSamples(workspace.env);
    writeTokens(workspace.dataDir, "imex", tokens("token-imex", "imex@example.com"));
    const failed = await answerSpokenRequest({
      context,
      domain: "imex",
      text: "como esta meu dia",
      google,
      provider: null,
      fetchImpl: async () => {
        throw new Error("rede");
      },
    });
    assert.equal(failed.status, "ok");
    assert.equal(failed.fontes?.agenda, "indisponivel");
    assert.equal(failed.fontes?.pendencias, "ok");
    assert.equal(failed.fontes?.checkpoint, "ok");
    const speak = failed.speak ?? "";
    assert.match(speak, /A agenda ficou indisponível/);
    assert.match(speak, /Não consegui consultar a agenda/);
    assert.match(speak, /Mapear o fluxo sintético/);
    assert.match(speak, /No projeto review:/);
    assert.doesNotMatch(speak, /não há reuniões/);
    assert.doesNotMatch(speak, /Pendência pessoal sintética/);
    assert.doesNotMatch(speak, /Pendência aluai sintética/);
  } finally {
    workspace.cleanup();
  }
});

test("ausência de registros não é falha de consulta", async () => {
  const workspace = cliWorkspace();
  const context = { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => NOW };
  const google = {
    clientId: "cliente",
    clientSecret: null,
    calendarios: { imex: "primary" },
  };
  try {
    writeTokens(workspace.dataDir, "imex", tokens("token-imex", "imex@example.com"));
    const empty = await answerSpokenRequest({
      context,
      domain: "imex",
      text: "Como está o meu dia?",
      google,
      provider: null,
      fetchImpl: async () => new Response(JSON.stringify({ items: [] }), { status: 200 }),
    });
    assert.equal(empty.status, "ok");
    assert.deepEqual(empty.fontes, { agenda: "vazio", pendencias: "vazio", checkpoint: "vazio" });
    assert.match(empty.speak ?? "", /Hoje: não há reuniões/);
    assert.match(empty.speak ?? "", /Não há pendências/);
    assert.match(empty.speak ?? "", /Não há checkpoint/);
    assert.doesNotMatch(empty.speak ?? "", /indisponível/);
  } finally {
    workspace.cleanup();
  }
});

test("voz pedido no domínio imex lê o local quando a conta está desconectada", () => {
  const workspace = cliWorkspace();
  try {
    registerSamples(workspace.env);
    const spoken = runCli(["voz", "pedido", "--dominio", "imex", "--texto", "Como está meu dia?"], workspace.env);
    assert.equal(spoken.status, 0, spoken.stderr);
    const body = JSON.parse(spoken.stdout) as {
      speak: string;
      fontes: { agenda: string; pendencias: string; checkpoint: string };
    };
    assert.equal(body.fontes.agenda, "indisponivel");
    assert.equal(body.fontes.pendencias, "ok");
    assert.equal(body.fontes.checkpoint, "ok");
    assert.match(body.speak, /A agenda ficou indisponível/);
    assert.match(body.speak, /não está conectada/);
    assert.match(body.speak, /Revisar o contrato sintético/);
    assert.match(body.speak, /No projeto review:/);
    assert.doesNotMatch(body.speak, /Pendência pessoal sintética/);
    assert.doesNotMatch(body.speak, /Checkpoint pessoal sintético/);
    assert.doesNotMatch(body.speak, /Pendência aluai sintética/);
    assert.doesNotMatch(body.speak, /Checkpoint aluai sintético/);
    assert.doesNotMatch(body.speak, /não há reuniões/);

    const other = runCli(
      ["voz", "pedido", "--dominio", "imex", "--texto", "como está meu dia no pessoal"],
      workspace.env,
    );
    assert.equal(other.status, 0, other.stderr);
    const blocked = JSON.parse(other.stdout) as { speak: string; fontes?: unknown };
    assert.equal(blocked.fontes, undefined);
    assert.doesNotMatch(blocked.speak, /Revisar o contrato sintético/);
    assert.doesNotMatch(blocked.speak, /Pendência pessoal sintética/);
  } finally {
    workspace.cleanup();
  }
});

function tokens(accessToken: string, email: string) {
  return {
    refreshToken: "r",
    accessToken,
    expiresAt: "2099-01-01T00:00:00.000Z",
    scope: GOOGLE_CONNECT_SCOPES.join(" "),
    email,
  };
}

function registerSamples(env: NodeJS.ProcessEnv): void {
  const records: string[][] = [
    [
      "registrar",
      "atividade",
      "--dominio",
      "imex",
      "--projeto",
      "financeiro",
      "--quando",
      "2026-11-30T09:00",
      "--texto",
      "Atividade sintética do financeiro",
      "--acao",
      "Mapear o fluxo sintético",
    ],
    [
      "registrar",
      "atividade",
      "--dominio",
      "imex",
      "--projeto",
      "review",
      "--quando",
      "2026-11-30T10:00",
      "--texto",
      "Atividade sintética do review",
      "--acao",
      "Revisar o contrato sintético",
    ],
    [
      "checkpoint",
      "--dominio",
      "imex",
      "--projeto",
      "review",
      "--quando",
      "2026-11-30T12:00",
      "--resumo",
      "Checkpoint sintético do review",
      "--proximo",
      "seguir o teste",
    ],
    [
      "checkpoint",
      "--dominio",
      "imex",
      "--projeto",
      "Ledger Norte",
      "--quando",
      "2026-11-30T08:00",
      "--resumo",
      "Parada norte sintética",
      "--proximo",
      "continuar o norte",
    ],
    [
      "registrar",
      "atividade",
      "--dominio",
      "pessoal",
      "--projeto",
      "financeiro",
      "--quando",
      "2026-11-30T09:30",
      "--texto",
      "Atividade pessoal sintética",
      "--acao",
      "Pendência pessoal sintética",
    ],
    [
      "checkpoint",
      "--dominio",
      "pessoal",
      "--projeto",
      "Ledger Pessoal",
      "--quando",
      "2026-11-30T13:00",
      "--resumo",
      "Checkpoint pessoal sintético",
      "--proximo",
      "ficar no pessoal",
    ],
    [
      "registrar",
      "atividade",
      "--dominio",
      "aluai",
      "--projeto",
      "oficina",
      "--quando",
      "2026-11-30T11:00",
      "--texto",
      "Atividade aluai sintética",
      "--acao",
      "Pendência aluai sintética",
    ],
    [
      "checkpoint",
      "--dominio",
      "aluai",
      "--projeto",
      "oficina",
      "--quando",
      "2026-11-30T11:30",
      "--resumo",
      "Checkpoint aluai sintético",
      "--proximo",
      "ficar no aluai",
    ],
  ];
  for (const args of records) {
    const result = runCli(args, env);
    assert.equal(result.status, 0, result.stderr);
  }
}
