import assert from 'node:assert/strict';
import type { LlmProvider } from '../src/domain/llm.js';
import { executeDialogueTurn, emptyDialogue } from '../src/application/voice/voice-dialogue.js';
import { checks } from '../src/application/conversation/dialogue-intents.js';
import type { DialogueStage } from '../src/application/conversation/dialogue-interpreter.js';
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
  let stages: readonly DialogueStage[] = [];
  let attempts = 0;
  const provider: LlmProvider = { id: 'openai-compatible', model: real?.model ?? 'fixture', async complete(request) {
    attempts++;
    const response = real ? await real.complete(request) : { provider: 'openai-compatible' as const, model: 'fixture', content: JSON.stringify(request.responseSchema?.name === "moah_refusal" ? { intencao: "Desistir ou recusar" } : request.responseSchema?.name === "moah_check" ? { intencao: checks[0] } : { etapas: [scenario.stage] }), toolCalls: [] };

    return response;
  } };
  const started = Date.now();
  try {
    const result = await executeDialogueTurn({ context: { dataDir: workspace.dataDir, timeZone: 'America/Sao_Paulo', now: () => new Date('2026-12-12T14:00:00Z') }, domain: 'pessoal', text: scenario.text, state: scenario.state?.() ?? emptyDialogue(), google: { clientId: null, clientSecret: null, calendarios: {} }, provider, onInterpretation: plan => { stages = plan; }, review: { probe: syntheticProbe, executor: syntheticExecutor(seen) }, agendaDomains: ['pessoal', 'imex', 'aluai'], fetchImpl: async () => { throw new Error('External network forbidden in corpus'); } });
    const types = scenario.accepted ?? [scenario.stage.tipo];
    assert.ok(stages.some(stage => types.includes(stage.tipo)), `stage=${stages.map(s => s.tipo)} expected=${types}`);
    assert.equal(seen.length, scenario.calls, `dispatch count for ${scenario.category}`);
    if (scenario.calls > 0) {
      assert.equal(result.status, 'ok');
      assert.ok(result.speak?.includes("Diagnóstico sintético"));
      for (const request of seen) assert.deepEqual(Object.keys(request).sort(), ['dominio', 'escopo', 'execucao', ...(request.objetivo ? ['objetivo'] : []), 'us'].sort());
    }
    if (scenario.category === 'confirmacao') {
      assert.equal(seen[0]?.us, 29728);
      assert.equal(seen[0]?.objetivo, undefined);
      assert.equal(result.dialogo.delegacaoPendente, null);
    }
    if (scenario.category === 'capacidade' && scenario.stage.tipo === 'capacidades') {
      assert.equal(result.tool, null);
      assert.equal(result.dialogo.delegacaoPendente ?? null, null);
      assert.ok(stages.some(stage => stage.tipo === 'capacidades' && stage.acao === (scenario.stage as { acao: string }).acao));
      if (scenario.stage.acao === 'imex') {
        assert.equal(result.dialogo.delegacaoAssunto, null);
        assert.match(result.speak ?? '', /IMEX/);
        assert.match(result.speak ?? '', /autorização/);
      } else {
        assert.equal(result.dialogo.delegacaoAssunto?.objetivo ?? 'geral', scenario.stage.acao);
      }
    }
    if (scenario.category === 'recusa') assert.equal(result.dialogo.delegacaoPendente ?? null, null);
    if (scenario.category === 'assunto_novo') assert.equal(result.dialogo.delegacaoPendente ?? null, null);
    if (scenario.category === 'estado') assert.match(result.speak ?? '', /não há análises/i);
    if (scenario.stage.tipo === 'delegar' && scenario.calls > 0) {
      assert.deepEqual(seen.map(item => String(item.us)), scenario.stage.us);
      assert.ok(seen.every(item => (item.objetivo ?? 'review') === (scenario.stage as { objetivo: string }).objetivo));
    }
    if (scenario.category === 'correcao') assert.equal(result.dialogo.delegacaoPendente?.us[0], '32265');
    if (scenario.category === 'pendencias') {
      assert.equal(result.tool, 'consultar_pendencias');
      assert.equal(result.dialogo.us, '29728');
      assert.equal(result.dialogo.delegacaoPendente ?? null, null);
    }
    if (scenario.stage.tipo === 'ferramenta' && scenario.stage.acao === 'agenda') {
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
