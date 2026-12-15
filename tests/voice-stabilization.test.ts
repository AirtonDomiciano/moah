import { checks } from "../src/application/conversation/dialogue-intents.js";
import assert from 'node:assert/strict';
import test from 'node:test';
import { voiceScenarios } from './fixtures/voice-conversations.js';
import { runScenario } from './voice-scenario-runner.js';
import { workItemEntities } from '../src/domain/work-item-entities.js';
import { parseInterpretation } from '../src/application/conversation/dialogue-interpreter.js';
for (const scenario of voiceScenarios) test(`${scenario.id} ${scenario.category}: ${scenario.text}`, async () => {
  const result = await runScenario(scenario);
  assert.equal(result.ok, true, JSON.stringify(result));
});
test('entidades não juntam IDs independentes nem capturam fragmentos ambíguos', () => {
  assert.deepEqual(workItemEntities('US-29-728'), { ids: ['29728'], ambiguous: false });
  assert.deepEqual(workItemEntities('US 29 728'), { ids: ['29728'], ambiguous: false });
  assert.deepEqual(workItemEntities('US 29728 e US 32265').ids, ['29728', '32265']);
  assert.equal(workItemEntities('US 29 72').ambiguous, true);
  assert.equal(workItemEntities('US 29728-32265').ambiguous, true);
});
test('contrato rejeita etapa inválida no meio do plano e campos extras', () => {
  for (const etapas of [[{ tipo: 'responder', texto: 'oi' }, { tipo: 'arbitraria' }], [{ tipo: 'confirmar', propostaId: 'x', us: '99999' }], [{ tipo: 'recusar' }, { tipo: 'delegar', objetivo: 'review', us: ['29728'], modo: 'solicitar' }]]) {
    assert.throws(() => parseInterpretation({ content: JSON.stringify({ etapas }), toolCalls: [], model: 'fixture' }));
  }
});

import { executeDialogueTurn, emptyDialogue } from '../src/application/voice/voice-dialogue.js';
import { pendingState } from './fixtures/voice-conversations.js';
import { syntheticExecutor, syntheticProbe } from './voice-scenario-runner.js';
import { cliWorkspace } from './helpers.js';
import type { LlmProvider } from '../src/domain/llm.js';
import type { DialogueStage } from '../src/application/conversation/dialogue-interpreter.js';
import { analysisTasks, executeAnalysisTask } from '../src/infrastructure/review/analysis-tasks.js';
import fs from 'node:fs';
import path from 'node:path';

function harness() {
  const w = cliWorkspace();
  const sent: Array<{ us: number; objetivo?: string }> = [];
  let state = emptyDialogue();
  let calls = 0;
  const base = { context: { dataDir: w.dataDir, timeZone: 'America/Sao_Paulo', now: () => new Date('2026-12-12T14:00:00Z') }, domain: 'pessoal' as const, google: { clientId: null, clientSecret: null, calendarios: {} }, review: { probe: syntheticProbe, executor: syntheticExecutor(sent) } };
  return { w, sent, base, get state() { return state; }, set state(value) { state = value; }, get calls() { return calls; }, async turn(text: string, stage: DialogueStage) {
    const provider: LlmProvider = { id: 'openai-compatible', model: 'fixture', async complete(request) { calls++; return { provider: 'openai-compatible', model: 'fixture', content: JSON.stringify(request.responseSchema?.name === 'moah_refusal' ? { intencao: 'Desistir ou recusar' } : request.responseSchema?.name === 'moah_check' ? { intencao: checks[0] } : { etapas: [stage] }), toolCalls: [] }; } };
    const result = await executeDialogueTurn({ ...base, text, state, provider }); state = result.dialogo; return result;
  } };
}
test('múltiplos turnos: capacidade, lote, confirmação natural, outra conversa e estado real', async () => {
  const h = harness();
  try {
    await h.turn('Você consegue fazer alguns reviews?', { tipo: 'capacidades', acao: 'review' });
    await h.turn('A 29728 e a 32265.', { tipo: 'delegar', objetivo: 'review', us: ['29728', '32265'], modo: 'solicitar' });
    assert.equal(h.sent.length, 0);
    const pending = h.state.delegacaoPendente!;
    await h.turn('Isso, pode fazer.', { tipo: 'confirmar', propostaId: pending.id });
    assert.deepEqual(h.sent.map(x => x.us), [29728, 32265]);
    await h.turn('Sim.', { tipo: 'confirmar', propostaId: pending.id });
    assert.equal(h.sent.length, 2);
    assert.equal(h.state.turns.some(t => t.texto.includes('Diagnóstico sintético')), false);
    await h.turn('Obrigado.', { tipo: 'encerrar', texto: 'Até depois.' });
    assert.deepEqual(h.state, emptyDialogue());
    await h.turn('Pode fazer.', { tipo: 'confirmar', propostaId: pending.id });
    assert.equal(h.sent.length, 2);
  } finally { h.w.cleanup(); }
});
test('proposta alterada, expirada ou de outra sessão não autoriza execução', async () => {
  const h = harness();
  try {
    h.state = pendingState();
    const id = h.state.delegacaoPendente!.id;
    await h.turn('Na verdade, a US32265.', { tipo: 'delegar', objetivo: 'review', us: ['32265'], modo: 'corrigir' });
    assert.notEqual(h.state.delegacaoPendente?.id, id);
    await h.turn('Sim.', { tipo: 'confirmar', propostaId: id });
    assert.equal(h.sent.length, 0);
    h.state = pendingState(); h.state.delegacaoPendente!.expiresAt = 1;
    await h.turn('Pode fazer.', { tipo: 'confirmar', propostaId: id });
    assert.equal(h.sent.length, 0);
    h.state = { ...pendingState(), dominio: 'imex' };
    await h.turn('Pode fazer.', { tipo: 'confirmar', propostaId: id });
    assert.equal(h.sent.length, 0);
  } finally { h.w.cleanup(); }
});
test('alvo inventado ou confirmação com outro número não chega ao executor', async () => {
  const h = harness();
  try {
    await h.turn('Revisa a US29728.', { tipo: 'delegar', objetivo: 'review', us: ['99999'], modo: 'solicitar' });
    assert.equal(h.sent.length, 0);
    h.state = pendingState();
    await h.turn('Sim, a US32265.', { tipo: 'confirmar', propostaId: h.state.delegacaoPendente!.id });
    assert.equal(h.sent.length, 0);
  } finally { h.w.cleanup(); }
});
test('falha do modelo mantém proposta sem executar; reparo limitado ocorre antes dos efeitos', async () => {
  const h = harness(); let calls = 0;
  try {
    const provider: LlmProvider = { id: 'openai-compatible', model: 'fixture', async complete(request) { calls++; return { provider: 'openai-compatible', model: 'fixture', toolCalls: [], content: calls === 1 ? '{}' : JSON.stringify(request.responseSchema?.name === 'moah_refusal' ? { intencao: 'Desistir ou recusar' } : request.responseSchema?.name === 'moah_check' ? { intencao: checks[0] } : { etapas: [{ tipo: 'confirmar', propostaId: pendingState().delegacaoPendente!.id }] }) }; } };
    const result = await executeDialogueTurn({ ...h.base, state: pendingState(), text: 'Pode seguir.', provider });
    assert.equal(calls, 3); assert.equal(h.sent.length, 1); assert.equal(result.status, 'ok');
    calls = 0;
    const invalid: LlmProvider = { ...provider, async complete() { calls++; return { provider: 'openai-compatible', model: 'fixture', toolCalls: [], content: '{}' }; } };
    await executeDialogueTurn({ ...h.base, state: pendingState(), text: 'Pode seguir.', provider: invalid });
    assert.equal(calls, 2); assert.equal(h.sent.length, 1);
  } finally { h.w.cleanup(); }
});
test('fila privada acompanha sem reenviar após conclusão, perda de worker ou claim repetido', async () => {
  const h = harness();
  try {
    const tasks = analysisTasks(h.w.dataDir, 60000, async () => process.pid);
    const task = await tasks.start('29728', 'review');
    assert.equal(task.enviado, false); assert.equal(task.estado, 'aguardando');
    assert.equal((await tasks.read(task.id))?.estado, 'aguardando');
    await executeAnalysisTask(h.w.dataDir, task.id, syntheticProbe, syntheticExecutor(h.sent));
    await executeAnalysisTask(h.w.dataDir, task.id, syntheticProbe, syntheticExecutor(h.sent));
    assert.equal(h.sent.length, 1);
    assert.equal((await tasks.read(task.id))?.estado, 'concluido');
    assert.equal((await tasks.read(task.id))?.enviado, true);
    assert.equal(fs.statSync(path.join(h.w.dataDir, 'imex', 'analises', `${task.id}.json`)).mode & 0o777, 0o600);
    const lost = analysisTasks(h.w.dataDir, 60000, async () => 99999999);
    const interrupted = await lost.start('32265', 'completude');
    assert.equal((await lost.read(interrupted.id))?.estado, 'interrompido');
    assert.equal(await tasks.read('../../config'), null);
    assert.equal(h.sent.length, 1);
  } finally { h.w.cleanup(); }
});
test('agenda sem permissão não lê outra conta, mas preserva assunto e data para esclarecimento', async () => {
  const h = harness();
  try {
    const result = await h.turn('E na Aluai?', { tipo: 'ferramenta', acao: 'agenda', valor: 'amanhã', contexto: 'aluai' });
    assert.equal(result.status, 'unavailable'); assert.equal(result.tool, null);
    assert.deepEqual(result.dialogo.consulta, { acao: 'agenda', valor: 'amanhã', contexto: 'aluai' });
  } finally { h.w.cleanup(); }
});

import { runSessionScenario } from "./voice-session-scenario.js";

test("sessão persistida atravessa lote, agenda, troca de domínio e acompanhamento", async () => {
  const result = await runSessionScenario();
  assert.ok(result.ok, JSON.stringify(result));
});

test("entidades separam outros números e recusam alvos incompletos", () => {
  for (const text of ["US 29728 no PR 12345", "US 29728 em 2026", "US 29 72", "US 29728 32265"]) {
    assert.equal(workItemEntities(text).ambiguous, true, text);
  }
  assert.deepEqual(workItemEntities("US 29728 e 32265"), { ids: ["29728", "32265"], ambiguous: false });
});

test("interpretador rejeita contrato com tipos coercíveis, chaves herdadas ou efeitos misturados", () => {
  for (const item of [
    { etapas: [{ tipo: "delegar", objetivo: ["review"], us: ["12345"], modo: "solicitar" }] },
    { etapas: [{ tipo: "__proto__" }] },
    { etapas: [{ tipo: "esclarecer", texto: "Confirma?", hipotese: 1 }] },
    { etapas: [{ tipo: "ferramenta", acao: "reminder", valor: "a" }, { tipo: "ferramenta", acao: "clock", valor: "" }] },
    { kind: "reply", text: "Resposta", action: "review" },
  ]) assert.throws(() => parseInterpretation({ model: "fixture", toolCalls: [], content: JSON.stringify(item) }));
});

test("nenhum envio após falha de interpretação, negação offline ou proposta de outro domínio", async () => {
  const h = harness();
  try {
    const invalid: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
      return { provider: "openai-compatible", model: "fixture", content: "texto fora do contrato", toolCalls: [] };
    } };
    const failed = await executeDialogueTurn({ ...h.base, state: emptyDialogue(), text: "Revisa a US 29728", provider: invalid });
    assert.equal(failed.status, "unavailable");
    await executeDialogueTurn({ ...h.base, state: emptyDialogue(), text: "Não faça o review da US 29728.", provider: null });
    await h.turn("Revisa a US 29728 da Aluai", { tipo: "delegar", objetivo: "review", us: ["29728"], modo: "propor" });
    assert.equal(h.state.delegacaoPendente ?? null, null);
    await h.turn("Revisa as US 29728 e 32265", { tipo: "delegar", objetivo: "review", us: ["29728"], modo: "solicitar" });
    assert.deepEqual(h.sent, []);
  } finally { h.w.cleanup(); }
});

test("fila que não iniciou não gera evidência de envio e o pedido pode ser retomado", async () => {
  const h = harness();
  try {
    const tasks = analysisTasks(h.w.dataDir, 60000, async () => { throw new Error("falha sintética"); });
    const result = await executeDialogueTurn({ ...h.base, tasks, provider: null, state: emptyDialogue(), text: "Revisa a US 29728" });
    assert.equal(result.status, "unavailable");
    assert.equal(result.dialogo.acoes.length, 0);
    assert.match(result.speak!, /não foi enviada/);
    assert.doesNotMatch(result.speak!, /falha sintética/);
    assert.deepEqual(h.sent, []);
  } finally { h.w.cleanup(); }
});

test("a agenda inventada pelo modelo não muda de conta sem contexto explícito", async () => {
  const h = harness();
  try {
    const result = await h.turn("Quais reuniões tenho hoje?", { tipo: "ferramenta", acao: "agenda", valor: "hoje", contexto: "imex" });
    assert.equal(result.status, "ambiguous");
    assert.equal(result.tool, null);
    assert.equal(result.dialogo.consulta ?? null, null);
  } finally { h.w.cleanup(); }
});
