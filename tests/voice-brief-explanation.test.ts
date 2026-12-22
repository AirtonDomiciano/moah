import assert from "node:assert/strict";
import test from "node:test";
import { capabilities, intents } from "../src/application/conversation/dialogue-intents.js";
import { emptyDialogue, executeDialogueTurn, type VoiceDialogue } from "../src/application/voice/voice-dialogue.js";
import type { LlmCompletionRequest, LlmProvider } from "../src/domain/llm.js";
import { pendingState } from "./fixtures/voice-conversations.js";
import { cliWorkspace } from "./helpers.js";
import { syntheticExecutor, syntheticProbe } from "./voice-scenario-runner.js";

function harness() {
  const workspace = cliWorkspace();
  const seen: LlmCompletionRequest[] = [];
  const sent: Array<{ us: number; objetivo?: string }> = [];
  let probes = 0;
  let tools = 0;
  let state: VoiceDialogue = emptyDialogue();
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-12T14:00:00Z") },
    domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} },
    review: { probe: { async inspect() { probes++; return { ...await syntheticProbe.inspect(), workspaceExiste: false, autenticado: false, authAusente: true, devopsImex: false, skillNaCli: false }; } }, executor: syntheticExecutor(sent) },
    tasks: { async start() { tools++; throw new Error("Não deve enfileirar."); }, async read() { tools++; return null; } },
    fetchImpl: async () => { tools++; throw new Error("Não deve consultar rede."); },
  };
  return {
    workspace, seen, sent, get probes() { return probes; }, get tools() { return tools; },
    get state() { return state; }, set state(value: VoiceDialogue) { state = value; },
    async turn(text: string, intent: string, etapas: unknown[] = [{ tipo: "responder", texto: "Explicação sintética." }]) {
      const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete(request) {
        seen.push(structuredClone(request));
        const content = request.responseSchema?.name === "moah_intent" ? { intencao: intent }
          : request.responseSchema?.name === "moah_capability" ? { intencao: capabilities.review } : { etapas };
        return { provider: "openai-compatible", model: "fixture", content: JSON.stringify(content), toolCalls: [] };
      } };
      const result = await executeDialogueTurn({ ...base, state, provider, text });
      state = result.dialogo;
      return result;
    },
  };
}

test("indisponibilidade fala breve e preserva detalhes verificados no terminal e contexto", async () => {
  const h = harness();
  try {
    const result = await h.turn("Você consegue fazer code review?", intents.ability);
    assert.equal(result.status, "unavailable");
    assert.ok(result.speak!.length < 150);
    assert.match(result.speak!, /Ainda não consigo/);
    assert.doesNotMatch(result.speak!, /workspace|MCP|skill|autenticado/i);
    for (const detail of [/workspace.*não existe/i, /não está autenticado/i, /devops-imex/, /review-us-imex/]) {
      assert.match(result.terminal, detail);
      assert.match(h.state.turns.at(-1)!.texto, detail);
    }
    assert.equal(h.probes, 1);
    assert.equal(h.tools, 0);
    assert.equal(h.sent.length, 0);
  } finally { h.workspace.cleanup(); }
});

test("não entendi pergunta a parte; a parte escolhida recebe só a explicação", async () => {
  const h = harness();
  try {
    await h.turn("Você consegue fazer code review?", intents.ability);
    const subject = h.state.delegacaoAssunto;
    const doubt = await h.turn("Não entendi.", intents.doubt);
    assert.equal(doubt.speak, "Em qual parte você ficou com dúvida?");
    assert.deepEqual(h.state.delegacaoAssunto, subject);
    const explanation = await h.turn("Na parte do workspace.", intents.explain, [{ tipo: "responder", texto: "Workspace é a pasta de trabalho do Cursor. A pasta configurada não foi encontrada." }]);
    assert.match(explanation.speak!, /pasta.*não foi encontrada/i);
    assert.doesNotMatch(explanation.speak!, /MCP|skill|qual parte/i);
    assert.equal(explanation.tool, null);
    const request = h.seen.filter(item => item.responseSchema?.name === "moah_dialogue").at(-1)!;
    assert.ok(request.messages.some(message => /workspace configurado não existe/i.test(message.content)));
    assert.ok(request.messages.some(message => message.content.includes("Em qual parte você ficou com dúvida?")));
    assert.equal(h.probes, 1, "explicação não repete o diagnóstico");
    assert.equal(h.tools, 0);
    assert.equal(h.sent.length, 0);
  } finally { h.workspace.cleanup(); }
});

test("pedido com ponto específico vai direto à explicação sem perguntar a parte", async () => {
  const h = harness();
  try {
    await h.turn("Você consegue fazer code review?", intents.ability);
    const result = await h.turn("O que significa autenticação?", intents.explain, [{ tipo: "responder", texto: "É o login que identifica sua conta no Cursor. A verificação anterior indicou que ele não estava autenticado." }]);
    assert.doesNotMatch(result.speak!, /qual parte/i);
    assert.equal(result.tool, null);
    assert.equal(h.probes, 1);
    assert.equal(h.tools, 0);
  } finally { h.workspace.cleanup(); }
});

test("exemplo mantém o assunto API e não retorna catálogo de capacidades", async () => {
  const h = harness();
  try {
    await h.turn("O que é uma API?", intents.general, [{ tipo: "responder", texto: "Uma API permite que dois sistemas troquem informações." }]);
    const result = await h.turn("Pode dar um exemplo?", intents.explain, [{ tipo: "responder", texto: "Por exemplo, um aplicativo pode consultar a previsão do tempo por uma API." }]);
    assert.match(result.speak!, /Por exemplo/);
    assert.doesNotMatch(result.speak!, /contextos especializados|Não anoto|Yogurt/);
    const request = h.seen.filter(item => item.responseSchema?.name === "moah_dialogue").at(-1)!;
    assert.ok(request.messages.some(message => message.content.includes("Uma API permite")));
    assert.equal(h.probes, 0);
    assert.equal(h.tools, 0);
    assert.equal(result.tool, null);
  } finally { h.workspace.cleanup(); }
});

test("dúvida sobre a resposta não consome autorização nem proposta pendente", async () => {
  const h = harness();
  try {
    h.state = pendingState();
    h.state.ultimoResultado = { ferramenta: null, status: "ok", resumo: "Você quer encaminhar a análise?" };
    const proposal = structuredClone(h.state.delegacaoPendente);
    const result = await h.turn("Fiquei com dúvida.", intents.doubt);
    assert.equal(result.speak, "Em qual parte você ficou com dúvida?");
    assert.deepEqual(h.state.delegacaoPendente, proposal);
    assert.equal(h.tools, 0);
    assert.equal(h.sent.length, 0);
  } finally { h.workspace.cleanup(); }
});

for (const stage of [
  { tipo: "ferramenta", acao: "reminder", valor: "Me lembra de beber água em dois minutos", contexto: null },
  { tipo: "delegar", objetivo: "review", us: ["29728"], modo: "solicitar" },
]) {
  test(`plano de explicação não pode executar ${stage.tipo}`, async () => {
    const h = harness();
    try {
      const result = await h.turn("Explica esse pedido da US 29728.", intents.explain, [stage]);
      assert.equal(result.status, "unavailable");
      assert.equal(result.dialogo.falhaModelo, "contrato_invalido");
      assert.equal(h.tools, 0);
      assert.equal(h.probes, 0);
      assert.equal(h.sent.length, 0);
    } finally { h.workspace.cleanup(); }
  });
}

test("dúvida sem resposta anterior pergunta o assunto sem inventar contexto", async () => {
  const h = harness();
  try {
    const result = await h.turn("Estou com dúvida.", intents.doubt);
    assert.equal(result.speak, "Sobre qual assunto você ficou com dúvida?");
    assert.equal(h.probes, 0);
    assert.equal(h.tools, 0);
  } finally { h.workspace.cleanup(); }
});
