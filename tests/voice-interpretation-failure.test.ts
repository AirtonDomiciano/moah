import assert from "node:assert/strict";
import test from "node:test";
import { emptyDialogue, executeDialogueTurn } from "../src/application/voice/voice-dialogue.js";
import { checks } from "../src/application/conversation/dialogue-intents.js";
import type { AnalysisTasks } from "../src/domain/dialogue-actions.js";
import { LlmProviderError, type LlmProvider } from "../src/domain/llm.js";
import { pendingState } from "./fixtures/voice-conversations.js";
import { cliWorkspace } from "./helpers.js";
import { syntheticExecutor, syntheticProbe } from "./voice-scenario-runner.js";

const invalidOutputs = [
  "texto fora do contrato",
  "{",
  JSON.stringify({ etapas: [{ tipo: "delegar", objetivo: "review", us: "29728", modo: "solicitar" }] }),
  JSON.stringify({ etapas: [{ tipo: "delegar", objetivo: "review", us: ["29728"], modo: "solicitar" }, { tipo: "invalido" }] }),
];

for (const [index, content] of invalidOutputs.entries()) {
  for (const queued of [false, true]) {
    test(`contrato inválido ${index + 1} não ${queued ? "enfileira" : "executa"} análise sem proposta`, async () => {
      const workspace = cliWorkspace();
      const sent: Array<{ us: number; objetivo?: string }> = [];
      let starts = 0;
      let calls = 0;
      const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
        calls++;
        return { provider: "openai-compatible", model: "fixture", content, toolCalls: [] };
      } };
      const tasks: AnalysisTasks = {
        async start(us, objetivo) { starts++; return { id: "synthetic", us, objetivo, estado: "aguardando", enviado: false }; },
        async read() { return null; },
      };
      try {
        const state = emptyDialogue();
        state.assunto = "review";
        state.us = "30315";
        state.delegacaoAssunto = { objetivo: "review", solicitado: true };
        state.tarefas = [{ id: "previous", us: "30315", objetivo: "review" }];
        state.turns = [{ papel: "usuario", texto: "Como está a análise anterior?" }];
        const original = structuredClone(state);
        const result = await executeDialogueTurn({
          context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-22T15:00:00Z") },
          domain: "imex", google: { clientId: null, clientSecret: null, calendarios: {} },
          provider, state, text: "Revisa a US 29728",
          review: { probe: syntheticProbe, executor: syntheticExecutor(sent) },
          ...(queued ? { tasks } : {}),
        });
        assert.equal(starts, 0);
        assert.deepEqual(sent, []);
        assert.equal(calls, 2, "somente uma tentativa de reparo");
        assert.equal(result.status, "unavailable");
        assert.equal(result.tool, null);
        assert.equal(result.conversa, "aberta");
        assert.match(result.speak!, /tentar de novo\?/);
        assert.equal(result.dialogo.falhaModelo, "contrato_invalido");
        assert.equal(result.dialogo.assunto, original.assunto);
        assert.equal(result.dialogo.us, original.us);
        assert.deepEqual(result.dialogo.delegacaoAssunto, original.delegacaoAssunto);
        assert.deepEqual(result.dialogo.tarefas, original.tarefas);
        assert.deepEqual(result.dialogo.acoes, original.acoes);
        assert.deepEqual(result.dialogo.turns.slice(0, original.turns.length), original.turns);
        assert.deepEqual(state, original, "não modifica o estado fornecido");
      } finally { workspace.cleanup(); }
    });
  }
}

test("plano sem resultado utilizável preserva o contexto e não cai no fallback", async () => {
  const workspace = cliWorkspace();
  const sent: Array<{ us: number; objetivo?: string }> = [];
  try {
    const state = emptyDialogue();
    state.assunto = "review";
    state.us = "30315";
    state.delegacaoAssunto = { objetivo: "review", solicitado: true };
    const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
      return { provider: "openai-compatible", model: "fixture", toolCalls: [],
        content: JSON.stringify({ etapas: [{ tipo: "recuperar", contextos: [], consulta: "" }] }) };
    } };
    const result = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() },
      domain: "imex", google: { clientId: null, clientSecret: null, calendarios: {} },
      provider, state, text: "Revisa a US 29728",
      review: { probe: syntheticProbe, executor: syntheticExecutor(sent) },
    });
    assert.deepEqual(sent, []);
    assert.equal(result.status, "unavailable");
    assert.equal(result.tool, null);
    assert.equal(result.dialogo.falhaModelo, "contrato_invalido");
    assert.equal(result.dialogo.assunto, state.assunto);
    assert.equal(result.dialogo.us, state.us);
    assert.deepEqual(result.dialogo.delegacaoAssunto, state.delegacaoAssunto);
  } finally { workspace.cleanup(); }
});

test("timeout de interpretação também não autoriza o fallback de análise", async () => {
  const workspace = cliWorkspace();
  const sent: Array<{ us: number; objetivo?: string }> = [];
  try {
    const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
      throw new LlmProviderError("timeout sintético", "timeout");
    } };
    const result = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() },
      domain: "imex", google: { clientId: null, clientSecret: null, calendarios: {} },
      provider, state: emptyDialogue(), text: "Revisa a US 29728",
      review: { probe: syntheticProbe, executor: syntheticExecutor(sent) },
    });
    assert.deepEqual(sent, []);
    assert.equal(result.status, "unavailable");
    assert.equal(result.tool, null);
    assert.equal(result.dialogo.falhaModelo, "timeout");
  } finally { workspace.cleanup(); }
});

test("confirmação inválida preserva proposta e reparo válido posterior executa uma vez", async () => {
  const workspace = cliWorkspace();
  const sent: Array<{ us: number; objetivo?: string }> = [];
  const state = pendingState();
  let calls = 0;
  let valid = false;
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete(request) {
    calls++;
    return { provider: "openai-compatible", model: "fixture", toolCalls: [], content:
      valid && calls > 1 ? JSON.stringify(request.responseSchema?.name === "moah_check"
        ? { intencao: checks[0] }
        : { etapas: [{ tipo: "confirmar", propostaId: state.delegacaoPendente!.id }] }) : "{}" };
  } };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-12T14:00:00Z") },
    domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} },
    provider, review: { probe: syntheticProbe, executor: syntheticExecutor(sent) },
  };
  try {
    const failed = await executeDialogueTurn({ ...base, state, text: "Pode seguir." });
    assert.equal(sent.length, 0);
    assert.equal(calls, 2);
    assert.deepEqual(failed.dialogo.delegacaoPendente, state.delegacaoPendente);
    calls = 0;
    valid = true;
    const recovered = await executeDialogueTurn({ ...base, state: failed.dialogo, text: "Pode seguir." });
    assert.equal(recovered.status, "ok");
    assert.equal(recovered.dialogo.falhaModelo, null);
    assert.deepEqual(sent.map(item => item.us), [29728]);
    assert.equal(calls, 3);
  } finally { workspace.cleanup(); }
});

test("relógio e despedida continuam locais após falha sem chamar o modelo", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
    calls++;
    return { provider: "openai-compatible", model: "fixture", content: "{}", toolCalls: [] };
  } };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-22T15:00:00Z") },
    domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} }, provider,
  };
  try {
    const failed = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Me explica uma API." });
    assert.equal(failed.status, "unavailable");
    assert.equal(calls, 2);
    const clock = await executeDialogueTurn({ ...base, state: failed.dialogo, text: "Que horas são?" });
    assert.equal(clock.status, "ok");
    assert.match(clock.speak!, /horas/);
    const closing = await executeDialogueTurn({ ...base, state: clock.dialogo, text: "Seria só isso. Obrigado." });
    assert.equal(closing.conversa, "encerrada");
    assert.deepEqual(closing.dialogo, emptyDialogue());
    assert.equal(calls, 2);
  } finally { workspace.cleanup(); }
});
