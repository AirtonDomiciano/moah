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
