import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { checks } from "../src/application/conversation/dialogue-intents.js";
import type { DialogueStage } from "../src/application/conversation/dialogue-interpreter.js";
import { emptyDialogue, executeDialogueTurn, type VoiceDialogue } from "../src/application/voice/voice-dialogue.js";
import type { ReviewContext, ReviewProbe } from "../src/application/actions/review-delegation.js";
import type { LlmProvider } from "../src/domain/llm.js";
import { analysisTasks, executeAnalysisTask } from "../src/infrastructure/review/analysis-tasks.js";
import { pendingState } from "./fixtures/voice-conversations.js";
import { cliWorkspace } from "./helpers.js";
import { syntheticExecutor, syntheticProbe } from "./voice-scenario-runner.js";

async function harness(overrides: Partial<ReviewContext> = {}) {
  const workspace = cliWorkspace();
  const context = { ...await syntheticProbe.inspect(), ...overrides };
  const sent: Array<{ us: number; objetivo?: string }> = [];
  let launches = 0;
  let starts = 0;
  let inspections = 0;
  let probeFailure = false;
  let state: VoiceDialogue = emptyDialogue();
  const probe: ReviewProbe = { async inspect() {
    inspections++;
    if (probeFailure) throw new Error("privado: /secret/workspace token=fake");
    return { ...context };
  } };
  const storage = analysisTasks(workspace.dataDir, 60_000, async () => { launches++; return process.pid; });
  const tasks = {
    async start(us: string, objetivo: Parameters<typeof storage.start>[1]) { starts++; return storage.start(us, objetivo); },
    read: storage.read,
  };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-12T14:00:00Z") },
    domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} },
    review: { probe, executor: syntheticExecutor(sent) }, tasks,
  };
  function provider(stage: DialogueStage): LlmProvider {
    return { id: "openai-compatible", model: "fixture", async complete(request) {
      return { provider: "openai-compatible", model: "fixture", toolCalls: [], content: JSON.stringify(
        request.responseSchema?.name === "moah_check" ? { intencao: checks[0] } : { etapas: [stage] }) };
    } };
  }
  return {
    workspace, context, sent, base, tasks, provider,
    get state() { return state; }, set state(value: VoiceDialogue) { state = value; },
    get starts() { return starts; }, get launches() { return launches; }, get inspections() { return inspections; },
    set probeFailure(value: boolean) { probeFailure = value; },
    async turn(text: string, stage: DialogueStage) {
      const result = await executeDialogueTurn({ ...base, text, state, provider: provider(stage) });
      state = result.dialogo;
      return result;
    },
  };
}

const blockers: Array<{ name: string; context: Partial<ReviewContext>; reason: RegExp }> = [
  { name: "autenticação ausente", context: { autenticado: false, authAusente: true }, reason: /não está autenticado/i },
  { name: "autenticação não confirmada", context: { autenticado: false }, reason: /confirmar a autenticação/i },
  { name: "workspace não configurado", context: { workspaceConfigurado: false }, reason: /workspace.*não está configurado/i },
  { name: "workspace inexistente", context: { workspaceExiste: false }, reason: /workspace.*não existe/i },
  { name: "CLI ausente", context: { comandoDisponivel: false }, reason: /comando.*não está disponível/i },
  { name: "MCP ausente", context: { devopsImex: false }, reason: /MCP.*devops-imex/i },
  { name: "skill ausente", context: { skillNaCli: false }, reason: /skill review-us-imex/i },
];

for (const blocker of blockers) {
  test(`${blocker.name}: capacidade e despacho concordam e não criam tarefa`, async () => {
    const h = await harness(blocker.context);
    try {
      const capability = await h.turn("Você consegue fazer code review?", { tipo: "capacidades", acao: "review" });
      assert.equal(capability.status, "unavailable");
      assert.match(capability.terminal, blocker.reason);
      await h.turn("A US 29728.", { tipo: "delegar", objetivo: "review", us: ["29728"], modo: "solicitar" });
      const proposal = h.state.delegacaoPendente!;
      assert.ok(proposal);
      const denied = await h.turn("Sim, somente para análise.", { tipo: "confirmar", propostaId: proposal.id });
      assert.equal(denied.status, "unavailable");
      assert.match(denied.speak!, /US 29728.*não foi enviada/i);
      assert.match(denied.terminal, blocker.reason);
      assert.doesNotMatch(denied.speak!, /entrou na fila|aguardando.*Cursor/i);
      assert.equal(h.starts, 0);
      assert.equal(h.launches, 0);
      assert.equal(h.sent.length, 0);
      assert.equal(h.state.tarefas?.length ?? 0, 0);
      assert.deepEqual(h.state.acoes, []);
      assert.equal(fs.existsSync(path.join(h.workspace.dataDir, "imex", "analises")), false);
    } finally { h.workspace.cleanup(); }
  });
}

for (const objetivo of ["review", "completude", "criterios", "tecnica"] as const) {
  test(`pedido direto de ${objetivo} também verifica antes da fila`, async () => {
    const h = await harness({ autenticado: false, authAusente: true });
    try {
      const result = await h.turn("Analise a US 29728.", { tipo: "delegar", objetivo, us: ["29728"], modo: "solicitar" });
      assert.equal(result.status, "unavailable");
      assert.match(result.terminal, /autenticado/i);
      assert.equal(h.starts, 0);
      assert.equal(h.launches, 0);
      assert.equal(h.sent.length, 0);
    } finally { h.workspace.cleanup(); }
  });
}

test("erro do probe falha fechado e não expõe a exceção na capacidade ou despacho", async () => {
  const h = await harness();
  h.probeFailure = true;
  try {
    const capability = await h.turn("Você consegue consultar a IMEX?", { tipo: "capacidades", acao: "imex" });
    const denied = await h.turn("Revisa a US 29728.", { tipo: "delegar", objetivo: "review", us: ["29728"], modo: "solicitar" });
    for (const result of [capability, denied]) {
      assert.equal(result.status, "unavailable");
      assert.match(result.speak!, /verificar.*disponibilidade/i);
      assert.doesNotMatch(JSON.stringify(result), /privado|secret|token=fake/);
    }
    assert.equal(h.starts, 0);
    assert.equal(h.sent.length, 0);
  } finally { h.workspace.cleanup(); }
});

test("capacidade pronta não substitui a checagem na confirmação posterior", async () => {
  const h = await harness();
  try {
    const capability = await h.turn("Você consegue fazer code review?", { tipo: "capacidades", acao: "review" });
    assert.equal(capability.status, "ok");
    await h.turn("A US 29728.", { tipo: "delegar", objetivo: "review", us: ["29728"], modo: "solicitar" });
    const proposal = h.state.delegacaoPendente!;
    h.context.autenticado = false;
    h.context.authAusente = true;
    const result = await h.turn("Sim.", { tipo: "confirmar", propostaId: proposal.id });
    assert.equal(result.status, "unavailable");
    assert.equal(h.starts, 0);
    assert.equal(h.sent.length, 0);
    assert.equal(h.inspections, 2);
  } finally { h.workspace.cleanup(); }
});

test("lote bloqueado não cria arquivos nem workers para nenhum alvo", async () => {
  const h = await harness({ workspaceExiste: false });
  try {
    const result = await h.turn("Revisa as US 29728 e 32265.", { tipo: "delegar", objetivo: "review", us: ["29728", "32265"], modo: "solicitar" });
    assert.equal(result.status, "unavailable");
    assert.match(result.speak!, /US 29728.*não foi enviada/i);
    assert.match(result.speak!, /US 32265.*não foi enviada/i);
    assert.equal(h.starts, 0);
    assert.equal(h.launches, 0);
    assert.equal(fs.existsSync(path.join(h.workspace.dataDir, "imex", "analises")), false);
  } finally { h.workspace.cleanup(); }
});

test("indisponibilidade não impede um novo pedido explícito após recuperar o executor", async () => {
  const h = await harness({ autenticado: false, authAusente: true });
  const stage = { tipo: "delegar", objetivo: "review", us: ["29728"], modo: "solicitar" } as const;
  try {
    await h.turn("Revisa a US 29728.", { ...stage, us: [...stage.us] });
    assert.equal(h.starts, 0);
    h.context.autenticado = true;
    h.context.authAusente = false;
    const queued = await h.turn("Revisa a US 29728.", { ...stage, us: [...stage.us] });
    assert.equal(queued.status, "ok");
    assert.equal(h.starts, 1);
    assert.equal(h.sent.length, 0);
    assert.match(queued.speak!, /envio.*ainda não.*confirmado/i);
  } finally { h.workspace.cleanup(); }
});

test("disponibilidade muda durante o lote: preserva a primeira tarefa e bloqueia a segunda", async () => {
  const h = await harness();
  const start = h.tasks.start;
  h.tasks.start = async (us, objetivo) => {
    const task = await start(us, objetivo);
    h.context.workspaceExiste = false;
    return task;
  };
  try {
    const result = await h.turn("Revisa as US 29728 e 32265.", { tipo: "delegar", objetivo: "review", us: ["29728", "32265"], modo: "solicitar" });
    assert.equal(result.status, "unavailable");
    assert.match(result.speak!, /US 29728.*fila local/i);
    assert.match(result.speak!, /US 32265.*não foi enviada/i);
    assert.equal(h.starts, 1);
    assert.equal(h.launches, 1);
    assert.deepEqual(h.state.tarefas?.map(task => task.us), ["29728"]);
    assert.deepEqual(h.state.acoes, ["review:29728"]);
    assert.equal(h.sent.length, 0);
  } finally { h.workspace.cleanup(); }
});

test("pedido offline explícito usa a mesma verificação antes de criar a tarefa", async () => {
  const h = await harness({ workspaceExiste: false });
  try {
    const result = await executeDialogueTurn({ ...h.base, state: emptyDialogue(), provider: null, text: "Revisa a US 29728." });
    assert.equal(result.status, "unavailable");
    assert.match(result.terminal, /workspace.*não existe/i);
    assert.equal(h.starts, 0);
    assert.equal(h.launches, 0);
    assert.equal(h.sent.length, 0);
  } finally { h.workspace.cleanup(); }
});

test("fila local não comprova envio; worker revalida e registra perda de autenticação sem executar", async () => {
  const h = await harness();
  try {
    const queued = await h.turn("Revisa a US 29728.", { tipo: "delegar", objetivo: "review", us: ["29728"], modo: "solicitar" });
    assert.equal(queued.status, "ok");
    assert.equal(h.starts, 1);
    assert.equal(h.sent.length, 0);
    assert.match(queued.speak!, /fila local/);
    assert.match(queued.speak!, /envio.*ainda não.*confirmado/i);
    const reference = h.state.tarefas![0]!;
    h.context.autenticado = false;
    h.context.authAusente = true;
    await executeAnalysisTask(h.workspace.dataDir, reference.id, h.base.review.probe, h.base.review.executor);
    const task = await h.tasks.read(reference.id);
    assert.equal(task?.estado, "falha");
    assert.equal(task?.enviado, false);
    assert.equal(task?.report?.status, "autenticacao");
    const status = await h.turn("Como está aquela análise?", { tipo: "tarefas" });
    assert.match(status.speak!, /não foi enviada/i);
    assert.match(status.speak!, /autenticação/i);
    await executeAnalysisTask(h.workspace.dataDir, reference.id, h.base.review.probe, h.base.review.executor);
    assert.equal(h.starts, 1);
    assert.equal(h.sent.length, 0);
    assert.equal(h.inspections, 2);
  } finally { h.workspace.cleanup(); }
});

test("worker pronto conclui uma vez; consultar estado e repetir o pedido não duplica", async () => {
  const h = await harness();
  try {
    await h.turn("Revisa a US 29728.", { tipo: "delegar", objetivo: "review", us: ["29728"], modo: "solicitar" });
    const reference = h.state.tarefas![0]!;
    await executeAnalysisTask(h.workspace.dataDir, reference.id, h.base.review.probe, h.base.review.executor);
    await executeAnalysisTask(h.workspace.dataDir, reference.id, h.base.review.probe, h.base.review.executor);
    const status = await h.turn("Como está aquela análise?", { tipo: "tarefas" });
    assert.match(status.speak!, /Diagnóstico sintético/);
    await h.turn("Revisa a US 29728.", { tipo: "delegar", objetivo: "review", us: ["29728"], modo: "solicitar" });
    assert.equal(h.starts, 1);
    assert.equal(h.sent.length, 1);
    assert.equal(h.inspections, 2);
  } finally { h.workspace.cleanup(); }
});

test("sem executor configurado e fora do domínio IMEX não há fila", async () => {
  const h = await harness();
  try {
    for (const config of [{ domain: "pessoal" as const, review: null }, { domain: "aluai" as const, review: h.base.review }]) {
      const result = await executeDialogueTurn({ ...h.base, ...config, state: emptyDialogue(), text: "Revisa a US 29728.",
        provider: h.provider({ tipo: "delegar", objetivo: "review", us: ["29728"], modo: "solicitar" }) });
      assert.notEqual(result.status, "ok");
    }
    assert.equal(h.starts, 0);
    assert.equal(h.inspections, 0);
    assert.equal(h.sent.length, 0);
  } finally { h.workspace.cleanup(); }
});

test("proposta não confirmada não executa preflight nem cria tarefa", async () => {
  const h = await harness();
  try {
    h.state = pendingState();
    await h.turn("Não.", { tipo: "recusar" });
    assert.equal(h.starts, 0);
    assert.equal(h.inspections, 0);
    assert.equal(h.sent.length, 0);
  } finally { h.workspace.cleanup(); }
});
