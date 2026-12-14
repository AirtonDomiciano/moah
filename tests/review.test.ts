import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { delegateReview, extractReviewPayload } from "../src/application/actions/review-delegation.js";
import type { ReviewContext, ReviewExecutor, ReviewTransport } from "../src/application/actions/review-delegation.js";
import { loadConfig } from "../src/infrastructure/config.js";
import { inspectCursorReview, locateReviewSkill, parseMcpNames, reviewAgentArgs } from "../src/infrastructure/review/cursor-review.js";
import { cliWorkspace, runCliAsync, tempDir } from "./helpers.js";

const EXECUCAO = "rev_11111111-1111-4111-8111-111111111111";

function ready(): ReviewContext {
  return {
    comandoDisponivel: true,
    autenticado: true,
    authAusente: false,
    workspaceConfigurado: true,
    workspaceExiste: true,
    devopsImex: true,
    arquiteturaNaLista: false,
    skillNaCli: true,
    skillForaDaCli: false,
    mcps: ["devops-imex"],
    versao: "fake",
  };
}

function transport(partial: Partial<ReviewTransport>): ReviewTransport {
  return {
    started: true,
    spawnError: null,
    exitCode: 0,
    stdout: "",
    stderr: "",
    timedOut: false,
    cancelled: false,
    ...partial,
  };
}

function envelope(body: unknown): string {
  return `${JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    result: JSON.stringify(body),
    session_id: "sintetico",
    request_id: "sintetico",
  })}\n`;
}

function successBody(us = 42): unknown {
  return {
    execucao: EXECUCAO,
    dominio: "imex",
    us,
    escopo: "analise",
    status: "concluido",
    prs: [{ repositorio: "repo-sintetico", pullRequestId: 7, url: "https://exemplo.invalid/pr/7" }],
    resumo: "Análise sintética.",
    evidencias: ["fixture"],
    erro: null,
  };
}

test("argumentos do agente ficam em modo ask e não liberam execução forçada", () => {
  const args = reviewAgentArgs("/tmp/workspace-sintetico", "pedido");
  assert.equal(args.includes("--mode"), true);
  assert.equal(args[args.indexOf("--mode") + 1], "ask");
  assert.equal(args.includes("--print"), true);
  assert.equal(args.includes("--force"), false);
  assert.equal(args.includes("--yolo"), false);
  assert.equal(args.includes("--workspace"), true);
});

test("análise simulada devolve a US enviada e não reenvia", async () => {
  let calls = 0;
  const report = await delegateReview({
    us: 42,
    execucao: EXECUCAO,
    signal: new AbortController().signal,
    probe: { async inspect() { return ready(); } },
    executor: {
      async run(request) {
        calls += 1;
        assert.equal(request.escopo, "analise");
        assert.equal(request.dominio, "imex");
        assert.equal(request.us, 42);
        return transport({ stdout: envelope(successBody()) });
      },
    },
  });
  assert.equal(calls, 1);
  assert.equal(report.status, "concluido");
  assert.equal(report.us, 42);
  assert.equal(report.execucao, EXECUCAO);
  assert.equal(report.prs[0]?.repositorio, "repo-sintetico");
  assert.equal(report.reenviado, false);
  assert.equal(report.tentativas, 1);
});

test("pré-checagem impede o envio quando falta autenticação ou a skill", async () => {
  for (const patch of [
    { autenticado: false, authAusente: true },
    { skillNaCli: false, skillForaDaCli: true },
    { devopsImex: false },
  ]) {
    let calls = 0;
    const report = await delegateReview({
      us: 42,
      execucao: EXECUCAO,
      signal: new AbortController().signal,
      probe: { async inspect() { return { ...ready(), ...patch }; } },
      executor: { async run() { calls += 1; return transport({}); } },
    });
    assert.equal(calls, 0);
    assert.equal(report.enviado, false);
    assert.equal(report.tentativas, 0);
    assert.equal(report.reenviado, false);
    assert.equal(report.status === "autenticacao" || report.status === "indisponivel", true);
  }
});

test("ausência do MCP de arquitetura não impede o envio quando o restante está pronto", async () => {
  let calls = 0;
  const report = await delegateReview({
    us: 42,
    execucao: EXECUCAO,
    signal: new AbortController().signal,
    probe: { async inspect() { return { ...ready(), arquiteturaNaLista: false }; } },
    executor: {
      async run() {
        calls += 1;
        return transport({ stdout: envelope(successBody()) });
      },
    },
  });
  assert.equal(calls, 1);
  assert.equal(report.status, "concluido");
});

test("timeout, autenticação, resposta inválida e cancelamento não reenviam", async () => {
  const cases: Array<{ name: string; executor: ReviewExecutor; status: string }> = [
    {
      name: "timeout",
      status: "timeout",
      executor: { async run() { return transport({ timedOut: true, stdout: envelope(successBody()) }); } },
    },
    {
      name: "autenticacao",
      status: "autenticacao",
      executor: {
        async run() {
          return transport({
            exitCode: 1,
            stderr: "Error: Authentication required. Please run 'cursor agent login' first.",
          });
        },
      },
    },
    {
      name: "invalida",
      status: "resposta_invalida",
      executor: { async run() { return transport({ stdout: envelope({ ...successBody() as object, execucao: "rev_00000000-0000-4000-8000-000000000000" }) }); } },
    },
    {
      name: "desconhecido",
      status: "desconhecido",
      executor: { async run() { return transport({ stdout: "sem json" }); } },
    },
    {
      name: "cancelado",
      status: "cancelado",
      executor: { async run() { return transport({ cancelled: true }); } },
    },
    {
      name: "ausente",
      status: "indisponivel",
      executor: { async run() { return transport({ started: false, spawnError: "enoent", exitCode: null }); } },
    },
  ];
  for (const item of cases) {
    let calls = 0;
    const report = await delegateReview({
      us: 42,
      execucao: EXECUCAO,
      signal: new AbortController().signal,
      probe: { async inspect() { return ready(); } },
      executor: {
        async run(request, signal) {
          calls += 1;
          return item.executor.run(request, signal);
        },
      },
    });
    assert.equal(report.status, item.status, item.name);
    assert.equal(calls, 1, item.name);
    assert.equal(report.reenviado, false, item.name);
  }
});

test("campo extra e US diferente tornam a resposta inválida", async () => {
  const base = successBody() as Record<string, unknown>;
  const parsed = extractReviewPayload(envelope(base));
  assert.equal((parsed as { us: number }).us, 42);
  for (const body of [{ ...base, voto: null }, { ...base, us: 43 }]) {
    let calls = 0;
    const report = await delegateReview({
      us: 42,
      execucao: EXECUCAO,
      signal: new AbortController().signal,
      probe: { async inspect() { return ready(); } },
      executor: {
        async run() {
          calls += 1;
          return transport({ stdout: envelope(body) });
        },
      },
    });
    assert.equal(report.status, "resposta_invalida");
    assert.equal(calls, 1);
    assert.equal(report.reenviado, false);
  }
});

test("a skill da CLI é um arquivo nas raízes conhecidas, não o store", () => {
  const root = tempDir("moah-skill-");
  try {
    const home = path.join(root.dir, "home");
    const workspace = path.join(root.dir, "workspace");
    fs.mkdirSync(path.join(home, ".agents", "skills", "review-us-imex"), { recursive: true });
    fs.writeFileSync(path.join(home, ".agents", "skills", "review-us-imex", "SKILL.md"), "fixture\n");
    assert.equal(locateReviewSkill(workspace, home).naCli, true);
  } finally {
    root.cleanup();
  }
});

test("nomes de MCP saem só de linhas nome: estado", () => {
  assert.deepEqual(parseMcpNames("devops-imex: ready\nAzure MCP Server: ready\nsegredo=abc\n"), [
    "devops-imex",
    "Azure MCP Server",
  ]);
});

test("configuração de review é opcional e não aceita caminho relativo", () => {
  const workspace = cliWorkspace();
  try {
    assert.equal(loadConfig(workspace.configDir).review.comando, "cursor");
    assert.equal(loadConfig(workspace.configDir).review.workspace, null);
    fs.writeFileSync(
      path.join(workspace.configDir, "config.json"),
      JSON.stringify({ timezone: "America/Sao_Paulo", review: { workspace: "relativo" } }),
    );
    assert.throws(() => loadConfig(workspace.configDir), /review\.workspace/);
  } finally {
    workspace.cleanup();
  }
});

test("a CLI distingue o executor simulado e não chama o Cursor real", async () => {
  const workspace = cliWorkspace();
  const scriptDir = tempDir("moah-falso-cursor-");
  try {
    const skillDir = path.join(workspace.dataDir, ".cursor", "skills", "review-us-imex");
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, "SKILL.md"), "---\nname: review-us-imex\n---\nFixture sintética.\n");
    const log = path.join(scriptDir.dir, "args.log");
    const script = path.join(scriptDir.dir, "falso-cursor.mjs");
    const modeFile = path.join(scriptDir.dir, "mode.txt");
    fs.writeFileSync(modeFile, "auth\n");
    fs.writeFileSync(script, `#!/usr/bin/env node
import fs from "node:fs";
const args = process.argv.slice(2);
const dir = new URL(".", import.meta.url);
fs.appendFileSync(new URL("args.log", dir), JSON.stringify(args) + "\\n");
const mode = fs.readFileSync(new URL("mode.txt", dir), "utf8").trim();
if (args[1] === "--version") {
  console.log("falso-cursor");
  process.exit(0);
}
if (args[1] === "status") {
  console.log(mode === "auth" ? "Not logged in" : "Logged in");
  process.exit(0);
}
if (args[1] === "mcp") {
  console.log("devops-imex: ready");
  process.exit(0);
}
if (args.includes("--print")) {
  if (args.includes("--force") || args.includes("--yolo") || !args.includes("ask")) {
    process.exit(2);
  }
  const prompt = args.at(-1) ?? "";
  const line = prompt.split("\\n").find((item) => item.startsWith("{"));
  const request = JSON.parse(line);
  if (mode === "espera") {
    setInterval(() => {}, 1000);
  } else {
  const body = {
    execucao: request.execucao,
    dominio: "imex",
    us: request.us,
    escopo: "analise",
    status: "concluido",
    prs: [{ repositorio: "repo-sintetico", pullRequestId: 7, url: "https://exemplo.invalid/pr/7" }],
    resumo: "Análise sintética do executor simulado.",
    evidencias: ["fixture"],
    erro: null,
  };
  console.log(JSON.stringify({ type: "result", result: JSON.stringify(body) }));
  process.exit(0);
  }
} else {
  process.exit(1);
}
`);
    fs.chmodSync(script, 0o755);
    const env = {
      ...workspace.env,
      MOAH_REVIEW_COMANDO: script,
      MOAH_REVIEW_WORKSPACE: workspace.dataDir,
    };
    const blocked = await runCliAsync(["review", "us", "42", "--execucao", EXECUCAO], env);
    assert.equal(blocked.status, 3, `${blocked.stdout}\n${blocked.stderr}`);
    assert.match(blocked.stdout, /status autenticacao/);
    assert.match(blocked.stdout, /enviado nao/);
    assert.equal(fs.readFileSync(log, "utf8").includes("--print"), false);

    fs.writeFileSync(modeFile, "ok\n");
    const sent = await runCliAsync(["--json", "review", "us", "42", "--execucao", EXECUCAO], env);
    assert.equal(sent.status, 0, sent.stderr);
    const report = JSON.parse(sent.stdout) as { status: string; us: number; reenviado: boolean; prs: Array<{ repositorio: string }> };
    assert.equal(report.status, "concluido");
    assert.equal(report.us, 42);
    assert.equal(report.reenviado, false);
    assert.equal(report.prs[0]?.repositorio, "repo-sintetico");
    const recorded = fs.readFileSync(log, "utf8");
    assert.equal(recorded.includes("--force"), false);
    assert.equal(recorded.includes("\"ask\""), true);
    assert.match(recorded, /analise/);

    fs.writeFileSync(log, "");
    fs.writeFileSync(modeFile, "espera\n");
    const timed = await runCliAsync(["review", "us", "42", "--execucao", EXECUCAO], {
      ...env,
      MOAH_REVIEW_TIMEOUT_MS: "200",
    });
    assert.equal(timed.status, 3);
    assert.match(timed.stdout, /status timeout/);
    assert.match(timed.stdout, /reenviado nao/);
    assert.equal(fs.readFileSync(log, "utf8").split("\n").filter((line) => line.includes("--print")).length, 1);
  } finally {
    workspace.cleanup();
    scriptDir.cleanup();
  }
});

test("workspace ausente não mascara a presença da CLI nem consulta MCP de outro diretório", async () => {
  const root = tempDir("moah-probe-");
  try {
    const command = path.join(root.dir, "cursor-fixture");
    fs.writeFileSync(command, '#!/bin/sh\ncase "$2" in\n--version) echo fixture ;;\nstatus) echo ok ;;\n*) echo "devops-imex: ready" ;;\nesac\n', { mode: 0o700 });
    const context = await inspectCursorReview({ comando: command, workspace: path.join(root.dir, "ausente"), timeoutMs: 1000 }, root.dir);
    assert.equal(context.workspaceExiste, false);
    assert.equal(context.comandoDisponivel, true);
    assert.equal(context.autenticado, true);
    assert.equal(context.devopsImex, false);
    assert.deepEqual(context.mcps, []);
  } finally { root.cleanup(); }
});
