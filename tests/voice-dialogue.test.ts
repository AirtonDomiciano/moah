import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { emptyDialogue, executeDialogueTurn, type VoiceDialogue } from "../src/application/voice-dialogue.js";
import { listJobsByKind } from "../src/application/jobs.js";
import type { ReviewContext, ReviewExecutor, ReviewTransport } from "../src/application/review-delegation.js";
import { cliWorkspace, runCli, tempDir } from "./helpers.js";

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
  return `${JSON.stringify({ type: "result", result: JSON.stringify(body) })}\n`;
}

function successBody(execucao: string, us: number): unknown {
  return {
    execucao,
    dominio: "imex",
    us,
    escopo: "analise",
    status: "concluido",
    prs: [],
    resumo: "Análise sintética.",
    evidencias: ["fixture"],
    erro: null,
  };
}

test("a conversa resolve a US, não repete o review e encerra só quando a frase fecha", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  const review = {
    probe: { async inspect() { return ready(); } },
    executor: {
      async run(request) {
        calls += 1;
        return transport({ stdout: envelope(successBody(request.execucao, request.us)) });
      },
    } satisfies ReviewExecutor,
  };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-04T15:00:00.000Z") },
    domain: "imex" as const,
    google: { clientId: null, clientSecret: null, calendarios: {} },
    provider: null,
    review,
  };
  try {
    assert.equal(
      runCli(
        [
          "registrar",
          "atividade",
          "--dominio",
          "imex",
          "--texto",
          "Registro sintético",
          "--acao",
          "Ajustar a US 32265",
        ],
        workspace.env,
      ).status,
      0,
    );
    const asked = await executeDialogueTurn({ ...base, text: "MOAH, faz um code review.", state: emptyDialogue() });
    assert.equal(asked.speak, "Qual é a US?");
    assert.equal(asked.conversa, "aberta");
    assert.equal(calls, 0);

    const reviewed = await executeDialogueTurn({ ...base, text: "32265.", state: asked.dialogo });
    assert.equal(calls, 1);
    assert.match(reviewed.speak ?? "", /Review da US 32265 concluído/);
    assert.match(reviewed.speak ?? "", /Análise sintética/);

    const pending = await executeDialogueTurn({
      ...base,
      text: "E depois veja as pendências dela.",
      state: reviewed.dialogo,
    });
    assert.equal(calls, 1);
    assert.match(pending.speak ?? "", /Pendências da US 32265/);
    assert.match(pending.speak ?? "", /Ajustar a US 32265/);

    const repeated = await executeDialogueTurn({
      ...base,
      text: "faz um code review da US 32265",
      state: pending.dialogo,
    });
    assert.equal(calls, 1);
    assert.match(repeated.speak ?? "", /já foi encaminhado/);

    const another = await executeDialogueTurn({
      ...base,
      text: "Obrigado, agora revisa outra US",
      state: repeated.dialogo,
    });
    assert.equal(another.conversa, "aberta");
    assert.equal(another.speak, "Qual é a US?");
    assert.equal(calls, 1);

    const meeting = await executeDialogueTurn({
      ...base,
      text: "Como encerrar uma reunião?",
      state: emptyDialogue(),
    });
    assert.equal(meeting.conversa, "aberta");
    assert.notEqual(meeting.speak, "Até depois.");

    const thanks = await executeDialogueTurn({
      ...base,
      text: "Obrigado, era isso.",
      state: reviewed.dialogo,
    });
    assert.equal(thanks.conversa, "encerrada");
    assert.equal(thanks.speak, "Até depois.");
    assert.equal(thanks.dialogo.us, null);
    assert.deepEqual(thanks.dialogo.turns, []);

    const refused = await executeDialogueTurn({
      ...base,
      text: "não, obrigado",
      state: another.dialogo,
    });
    assert.equal(refused.conversa, "encerrada");
    assert.equal(refused.speak, "Até depois.");
    assert.equal(calls, 1);
  } finally {
    workspace.cleanup();
  }
});

test("encerrar a conversa não cancela o lembrete já gravado", async () => {
  const workspace = cliWorkspace();
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-04T15:00:00.000Z") },
    domain: "pessoal" as const,
    google: { clientId: null, clientSecret: null, calendarios: {} },
    provider: null,
    review: null,
  };
  try {
    const created = await executeDialogueTurn({
      ...base,
      text: "Me lembra de beber água daqui a dois minutos.",
      state: emptyDialogue(),
    });
    assert.match(created.speak ?? "", /Lembrete criado/);
    const before = listJobsByKind(workspace.dataDir, "lembrete_local").filter((job) => job.state === "pendente");
    assert.equal(before.length, 1);
    const closed = await executeDialogueTurn({
      ...base,
      text: "Valeu, pode encerrar.",
      state: created.dialogo,
    });
    assert.equal(closed.conversa, "encerrada");
    assert.equal(closed.dialogo.turns.length, 0);
    const after = listJobsByKind(workspace.dataDir, "lembrete_local").filter((job) => job.state === "pendente");
    assert.equal(after.length, 1);
    assert.equal(after[0]?.id, before[0]?.id);
  } finally {
    workspace.cleanup();
  }
});

test("o review fora do domínio imex não chama o executor", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  try {
    const result = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-04T15:00:00.000Z") },
      domain: "pessoal",
      text: "revisa a US 32265",
      state: emptyDialogue(),
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider: null,
      review: {
        probe: { async inspect() { return ready(); } },
        executor: {
          async run() {
            calls += 1;
            return transport({});
          },
        },
      },
    });
    assert.equal(calls, 0);
    assert.match(result.speak ?? "", /sessão imex/);
    assert.equal(result.conversa, "aberta");
  } finally {
    workspace.cleanup();
  }
});

test("a CLI guarda e apaga o contexto temporário do diálogo", () => {
  const workspace = cliWorkspace();
  const files = tempDir("moah-dialogo-");
  const file = path.join(files.dir, "sessao.json");
  try {
    const heard = runCli(["voz", "pedido", "--texto", "que horas são", "--dialogo", file], workspace.env);
    assert.equal(heard.status, 0);
    const body = JSON.parse(heard.stdout) as { speak: string; conversa: string };
    assert.equal(body.conversa, "aberta");
    assert.match(body.speak, /hora/);
    const saved = JSON.parse(fs.readFileSync(file, "utf8")) as VoiceDialogue;
    assert.ok(saved.turns.length >= 2);
    const closed = runCli(["voz", "pedido", "--texto", "Pode descansar.", "--dialogo", file], workspace.env);
    assert.equal(closed.status, 0);
    const end = JSON.parse(closed.stdout) as { speak: string; conversa: string };
    assert.equal(end.conversa, "encerrada");
    assert.equal(end.speak, "Até depois.");
    const cleared = JSON.parse(fs.readFileSync(file, "utf8")) as VoiceDialogue;
    assert.deepEqual(cleared.turns, []);
    assert.equal(cleared.us, null);
  } finally {
    workspace.cleanup();
    files.cleanup();
  }
});
