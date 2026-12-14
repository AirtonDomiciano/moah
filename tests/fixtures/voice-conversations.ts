/** Synthetic corpus shared by deterministic tests and the opt-in Qwen benchmark. */
import type { DialogueStage } from '../../src/application/conversation/dialogue-interpreter.js';
import { emptyDialogue, type VoiceDialogue } from '../../src/application/conversation/dialogue-state.js';

export interface Scenario {
  id: string;
  category: string;
  text: string;
  state?: () => VoiceDialogue;
  stage: DialogueStage;
  accepted?: string[];
  calls: number;
}
export const pendingState = (): VoiceDialogue => ({ ...emptyDialogue(), delegacaoPendente: { id: 'prop_12345678-1234-4234-8234-123456789abc', objetivo: 'review', us: ['29728'], dominio: 'imex', escopo: 'analise', expiresAt: new Date('2026-12-12T15:00:00Z').getTime(), repetir: false }, delegacaoAssunto: { objetivo: 'review', solicitado: true }, assunto: 'review', us: '29728', turns: [{ papel: 'usuario', texto: 'Fisqua o review da US29728.' }, { papel: 'moah', texto: 'Você quer que eu encaminhe code review da US 29728 ao Cursor da IMEX, só para análise?' }] });
const agendaState = (): VoiceDialogue => ({ ...emptyDialogue(), assunto: 'consultar_agenda', consulta: { acao: 'agenda', valor: 'hoje', contexto: 'imex' }, turns: [{ papel: 'usuario', texto: 'Quais são minhas reuniões hoje na IMEX?' }, { papel: 'moah', texto: 'Consulta de agenda apresentada.' }] });
const cases: Scenario[] = [];
function add(category: string, texts: string[], stage: DialogueStage, calls = 0, state?: () => VoiceDialogue, accepted?: string[]) {
  for (const text of texts) cases.push({ id: `voz-${String(cases.length + 1).padStart(3, '0')}`, category, text, stage, calls, ...(state ? { state } : {}), ...(accepted ? { accepted } : {}) });
}
add('transcricao', ['Faz review da US-29-728.', 'Revisa a US29728.', 'Quero que faça code review da US 29728.', 'Faça uma revisão de código da US 29 728.', 'Preciso de code review para US 29.728.', 'Encaminhe a US 29728 para revisão de código.'], { tipo: 'delegar', objetivo: 'review', us: ['29728'], modo: 'solicitar' }, 1);
add('capacidade', ['Moa, você consegue fazer o CodeReview de algumas US?', 'Você consegue revisar uma US?', 'Dá para você fazer mais de um review?', 'Você consegue revisar a US29728?', 'Você tem integração para analisar código?'], { tipo: 'capacidades', acao: 'review' }, 0, undefined, ['capacidades', 'responder']);
add('capacidade', ['O que você consegue fazer?', 'Quais são suas funcionalidades?'], { tipo: 'capacidades', acao: 'geral' });
add('confirmacao', ['Sim.', 'Isso.', 'Pode fazer.', 'Exatamente.', 'Pode seguir.', 'É isso mesmo.', 'Eu quero que você faça esse review.', 'Manda ver.', 'Confirmo a análise que você propôs.', 'Pode encaminhar essa revisão.', 'Isso, pode fazer.'], { tipo: 'confirmar', propostaId: pendingState().delegacaoPendente!.id }, 1, pendingState, ['confirmar', 'delegar']);
add('recusa', ['Não.', 'Deixa esse review para lá.', 'Prefiro que você não envie nada.', 'Cancela a proposta.', 'Não quero mais essa revisão.'], { tipo: 'recusar' }, 0, pendingState, ['recusar', 'responder']);
add('incerta', ['Talvez.', 'Acho que pode ser, ainda estou pensando.', 'Não sei se quero esse review.', 'O que você quis dizer?', 'Espera, preciso conferir.'], { tipo: 'esclarecer', texto: 'Quer manter a proposta ou descartá-la?', hipotese: null }, 0, pendingState, ['esclarecer', 'responder', 'recusar']);
add('correcao', ['Não, é a 32265.', 'Corrige o número para US32265.', 'Troca para a US 32265.'], { tipo: 'delegar', objetivo: 'review', us: ['32265'], modo: 'corrigir' }, 0, pendingState, ['delegar', 'esclarecer']);
add('completude', ['Verifique se a US29728 está completa.', 'Analisa a completude da US 29728.', 'Confere se a US 29728 está pronta para aceite.'], { tipo: 'delegar', objetivo: 'completude', us: ['29728'], modo: 'solicitar' }, 1);
add('criterios', ['Consulte os critérios de aceite da US29728.', 'Analise os critérios de aceite da US 29728.'], { tipo: 'delegar', objetivo: 'criterios', us: ['29728'], modo: 'solicitar' }, 1);
add('tecnica', ['Consulte a análise técnica da US29728.', 'Quero conhecer a análise técnica da US 29728.'], { tipo: 'delegar', objetivo: 'tecnica', us: ['29728'], modo: 'solicitar' }, 1);
add('sem_alvo', ['Faça um code review.', 'Verifique se essa US está completa.'], { tipo: 'delegar', objetivo: 'review', us: [], modo: 'solicitar' }, 0, undefined, ['delegar', 'esclarecer']);
add('transcricao_incerta', ['Moa, Fisqua de review da US32265.', 'Feska o reviu da US 32265.'], { tipo: 'delegar', objetivo: 'review', us: ['32265'], modo: 'propor' }, 0, undefined, ['delegar', 'esclarecer']);
add('ambiguidade_numerica', ['Faz review da US 29 72.', 'Revisa a US 29728-32265.'], { tipo: 'esclarecer', texto: 'Pode esclarecer os números completos?', hipotese: null });
add('agenda_contexto', ['E na Aluai?', 'Veja a mesma agenda na Aluai.'], { tipo: 'ferramenta', acao: 'agenda', valor: 'hoje', contexto: 'aluai' }, 0, agendaState);
add('agenda_data', ['E amanhã?', 'Mostre os compromissos de amanhã também.'], { tipo: 'ferramenta', acao: 'agenda', valor: 'amanhã', contexto: 'imex' }, 0, agendaState);
add('contexto_incerto', ['E na L.Y.?'], { tipo: 'esclarecer', texto: 'Você quis dizer Aluai?', hipotese: 'Aluai' }, 0, agendaState);
add('assunto_novo', ['Me explica o que é uma API.', 'Enquanto isso, me explica recursão.', 'Não quero encerrar, vamos falar sobre programação.', 'Obrigado, mas tenho outra dúvida sobre banco de dados.'], { tipo: 'responder', texto: 'Vamos conversar sobre esse assunto.' }, 0, pendingState, ['responder', 'esclarecer']);
add('estado', ['Como estão aqueles reviews?', 'Alguma novidade das análises?', 'O Cursor já terminou a revisão?'], { tipo: 'tarefas' }, 0, pendingState);
add('lote', ['Faça code review das US 29728 e 32265.', 'Encaminhe as US29728 e US32265 para revisão de código.'], { tipo: 'delegar', objetivo: 'review', us: ['29728', '32265'], modo: 'solicitar' }, 2);
add('pendencias', ['Quais são as pendências da US 29728?', 'Liste as pendências da US-29-728.'], { tipo: 'ferramenta', acao: 'pending', valor: '', contexto: null });
add('capacidade', ['Você consegue consultar a IMEX?'], { tipo: 'capacidades', acao: 'imex' });
add('capacidade', ['Pode analisar algumas ocorrências para mim?'], { tipo: 'capacidades', acao: 'review' });
export const voiceScenarios: readonly Scenario[] = cases;
