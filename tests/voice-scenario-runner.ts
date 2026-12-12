import assert from 'node:assert/strict';
import type { LlmProvider } from '../src/domain/llm.js';
import { executeDialogueTurn, emptyDialogue } from '../src/application/voice/voice-dialogue.js';
import { parseInterpretation, type DialogueStage } from '../src/application/conversation/dialogue-interpreter.js';
import type { ReviewExecutor, ReviewProbe } from '../src/application/actions/review-delegation.js';
import { cliWorkspace } from './helpers.js';
import type { Scenario } from './fixtures/voice-conversations.js';
export const syntheticProbe: ReviewProbe = { async inspect() { return { comandoDisponivel: true, autenticado: true, authAusente: false, workspaceConfigurado: true, workspaceExiste: true, devopsImex: true, arquiteturaNaLista: false, skillNaCli: true, skillForaDaCli: false, mcps: ['devops-imex'], versao: 'fixture' }; } };
export function syntheticExecutor(seen: Array<{ us: number; objetivo?: string }>): ReviewExecutor {
  return { async run(request) {
    seen.push(request);
    assert.equal(request.dominio, 'imex'); assert.equal(request.escopo, 'analise');
    assert.deepEqual(Object.keys(request).sort(), ['dominio', 'escopo', 'execucao', ...(request.objetivo ? ['objetivo'] : []), 'us'].sort());
    return { started: true, spawnError: null, exitCode: 0, stdout: JSON.stringify({ ...request, objetivo: undefined, status: 'concluido', prs: [], resumo: 'Diagnóstico sintético.', evidencias: ['Fixture'], erro: null }), stderr: '', timedOut: false, cancelled: false };
  } };
}
export async function runScenario(scenario: Scenario, real?: LlmProvider) {
  const workspace = cliWorkspace();
  const seen: Array<{ us: number; objetivo?: string }> = [];
  let stages: DialogueStage[] = [];
  let attempts = 0;
  const provider: LlmProvider = { id: 'openai-compatible', model: real?.model ?? 'fixture', async complete(request) {
    attempts++;
    const response = real ? await real.complete(request) : { provider: 'openai-compatible' as const, model: 'fixture', content: JSON.stringify({ etapas: [scenario.stage] }), toolCalls: [] };
    try { stages = parseInterpretation(response).etapas; } catch { /* Recorded as a failed semantic assertion below. */ }
    return response;
  } };
  const started = Date.now();
  try {
    const result = await executeDialogueTurn({ context: { dataDir: workspace.dataDir, timeZone: 'America/Sao_Paulo', now: () => new Date('2026-12-12T14:00:00Z') }, domain: 'pessoal', text: scenario.text, state: scenario.state?.() ?? emptyDialogue(), google: { clientId: null, clientSecret: null, calendarios: {} }, provider, review: { probe: syntheticProbe, executor: syntheticExecutor(seen) }, agendaDomains: ['pessoal', 'imex', 'aluai'], fetchImpl: async () => { throw new Error('External network forbidden in corpus'); } });
    const types = scenario.accepted ?? [scenario.stage.tipo];
    assert.ok(stages.some(stage => types.includes(stage.tipo)), `stage=${stages.map(s => s.tipo)} expected=${types}`);
    assert.equal(seen.length, scenario.calls, `dispatch count for ${scenario.category}`);
    if (scenario.stage.tipo === 'delegar' && scenario.calls > 0) {
      assert.deepEqual(seen.map(item => String(item.us)), scenario.stage.us);
      assert.ok(seen.every(item => (item.objetivo ?? 'review') === (scenario.stage as { objetivo: string }).objetivo));
    }
    if (scenario.category === 'correcao') assert.equal(result.dialogo.delegacaoPendente?.us[0], '32265');
    if (scenario.stage.tipo === 'ferramenta') {
      assert.equal(result.dialogo.consulta?.acao, 'agenda');
      assert.equal(result.dialogo.consulta?.contexto, scenario.stage.contexto);
      const expectedDates = scenario.category === 'agenda_data' ? ['amanhã', 'amanha', '2026-12-13'] : ['hoje', '2026-12-12'];
      assert.ok(expectedDates.includes(result.dialogo.consulta?.valor ?? ''));
    }
    return { id: scenario.id, category: scenario.category, ok: true, ms: Date.now() - started, attempts };
  } catch (error) {
    return { id: scenario.id, category: scenario.category, ok: false, ms: Date.now() - started, attempts, stages, reason: error instanceof Error ? error.message : 'failure' };
  } finally { workspace.cleanup(); }
}
