import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { readAcceptanceReference } from "../src/infrastructure/review/cursor-review.js";
import { completenessIntent } from "../src/domain/completeness.js";
import { buildReviewPrompt } from "../src/application/actions/review-delegation.js";
import { emptyDialogue, executeDialogueTurn } from "../src/application/voice/voice-dialogue.js";
import type { ReviewExecutor, ReviewProbe } from "../src/application/actions/review-delegation.js";
import { cliWorkspace, runCli } from "./helpers.js";

const prior = { assunto: null, us: null, pergunta: null };
test("completude reconhece número/link sem confundir com code review ou autorização de escrita", () => {
  assert.deepEqual(completenessIntent("Analisa essa US 12345 se está completa", prior), { us: "12345" });
  assert.deepEqual(completenessIntent("Verifica se essa US está completa https://dev.azure.com/example/project/_boards/board?workitem=12345", prior), { us: "12345" });
  assert.deepEqual(completenessIntent("Analisa essa US se está completa", prior), { us: null });
  assert.deepEqual(completenessIntent("Analisa US 12345 e US 12346 se estão completas para aceite", prior), { us: null });
  assert.equal(completenessIntent("Faz code review da US 12345", prior), null);
  assert.equal(completenessIntent("Analisa essa US 12345 se está completa e faça merge", prior), null);
  assert.equal(completenessIntent("analisa novamente", prior), null);
});

test("pedido de completude prepara auditoria atual e nenhuma alteração externa", () => {
  const prompt = buildReviewPrompt({ execucao: "rev_00000000-0000-0000-0000-000000000000", dominio: "imex", us: 12345, escopo: "analise", objetivo: "completude" });
  assert.match(prompt, /consultas atuais/);
  assert.match(prompt, /RC vigente/);
  assert.match(prompt, /Não verificado/);
  assert.match(prompt, /Apenas leitura/);
  assert.match(prompt, /não impor master/i);
});

test("diálogo pede US, delega completude, repete leitura e isola nova sessão e domínio", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  const executions: string[] = [];
  const probe: ReviewProbe = { async inspect() { return { comandoDisponivel: true, autenticado: true, authAusente: false, workspaceConfigurado: true, workspaceExiste: true, devopsImex: true, arquiteturaNaLista: false, skillNaCli: true, skillForaDaCli: false, mcps: ["devops-imex"], versao: "fixture" }; } };
  const executor: ReviewExecutor = { async run(request) {
    calls++;
    executions.push(request.execucao);
    assert.equal(request.objetivo, "completude");
    return { started: true, spawnError: null, exitCode: 0, stderr: "", timedOut: false, cancelled: false, stdout: JSON.stringify({ execucao: request.execucao, dominio: "imex", us: request.us, escopo: "analise", status: "concluido", prs: [], resumo: "Com pendências: falta conferir destino.", evidencias: ["fixture atual"], erro: null }) };
  } };
  const base = { context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-01-01T10:00:00Z") }, domain: "imex" as const, google: { clientId: null, clientSecret: null, calendarios: {} }, provider: null, review: { probe, executor } };
  try {
    const asked = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Analisa essa US se está completa" });
    assert.equal(calls, 0);
    assert.match(asked.speak!, /número da US/);
    const answer = await executeDialogueTurn({ ...base, state: asked.dialogo, text: "12345" });
    assert.equal(calls, 1);
    assert.equal(answer.tool, "analisar_completude_us");
    assert.match(answer.terminal, /fixture atual/);
    const again = await executeDialogueTurn({ ...base, state: answer.dialogo, text: "analisa novamente" });
    assert.equal(calls, 2);
    assert.notEqual(executions[0], executions[1]);
    assert.match(again.speak!, /Com pendências/);
    assert.equal(completenessIntent("analisa novamente", emptyDialogue()), null);
    const denied = await executeDialogueTurn({ ...base, domain: "pessoal", state: emptyDialogue(), text: "Analisa a US 12345 se está completa" });
    assert.equal(denied.status, "denied");
    assert.equal(calls, 2);
  } finally { workspace.cleanup(); }
});

test("referência privada exige arquivo absoluto, existente, não vazio e limitado", () => {
  const workspace = cliWorkspace();
  try {
    assert.throws(() => readAcceptanceReference(undefined), /MOAH_IMEX_ACCEPTANCE_RULES/);
    assert.throws(() => readAcceptanceReference("relative.md"), /absoluto/);
    const file = path.join(workspace.dataDir, "rules.md");
    assert.throws(() => readAcceptanceReference(file));
    fs.writeFileSync(file, " ");
    assert.throws(() => readAcceptanceReference(file), /vazia/);
    fs.writeFileSync(file, "x".repeat(120001));
    assert.throws(() => readAcceptanceReference(file), /120 KB/);
    fs.writeFileSync(file, "Fonte sintética versionada");
    assert.equal(readAcceptanceReference(file), "Fonte sintética versionada");
  } finally { workspace.cleanup(); }
});

test("CLI de texto reconhece completude sem arquivo de diálogo e não chama executor sem alvo", () => {
  const workspace = cliWorkspace();
  try {
    const result = runCli(["voz", "pedido", "--dominio", "imex", "--texto", "Analisa essa US se está completa"], workspace.env);
    assert.equal(result.status, 0, result.stderr);
    const body = JSON.parse(result.stdout) as { status: string; speak: string; tool: string | null };
    assert.equal(body.status, "ambiguous");
    assert.equal(body.tool, null);
    assert.match(body.speak, /número da US/);
  } finally { workspace.cleanup(); }
});

test("completude usa entidades compartilhadas e distingue consulta de critérios de aceite", () => {
  for (const id of ["US-29-728", "US29728", "US 29.728", "US 29 728"]) {
    assert.deepEqual(completenessIntent(`Analise se a ${id} está pronta`, prior), { us: "29728" });
  }
  assert.deepEqual(completenessIntent("Verifique se a US 29 72 está completa", prior), { us: null });
  assert.equal(completenessIntent("Analise os critérios de aceite da US 29728", prior), null);
  assert.equal(completenessIntent("Não verifique se a US 29728 está completa", prior), null);
});
