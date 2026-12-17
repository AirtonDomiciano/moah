# Onde encontrar o código do MOAH

Organização aplicada em 07/12/2026, sobre `cae043a`. Decisão: [ADR 0025](../decisoes/0025-organizacao-modular-e-dependencias.md). Rastreio: [issue 11](https://github.com/AirtonDomiciano/moah/issues/11).

## Mapa atual

| Quero trabalhar em… | Onde procurar | Entrada principal |
| --- | --- | --- |
| Comandos e argumentos | `src/cli/` | `main.ts`, `run.ts`, `voz.ts` |
| Montagem e preparo do provedor de voz | `src/bootstrap/` | `voice-model.ts`, `voice-readiness.ts` |
| Regras e contratos compartilhados | `src/domain/` | `policy.ts`, `voice.ts`, `llm.ts`, `types.ts` |
| Conversa, identidade e contextos | `src/application/conversation/` | `converse.ts`, `dialogue-interpreter.ts`, `dialogue-intents.ts`, `dialogue-state.ts`, `dialogue-context.ts`, `context-catalog.ts` |
| Sessão e pedidos de voz | `src/application/voice/` | `voice-dialogue.ts`, `offline-requests.ts`, `voice-request.ts`, `voice-session.ts` |
| Registros, pendências e checkpoints | `src/application/memory/` | `work-log.ts`, `query-tools.ts` |
| Política de execução e delegação | `src/application/actions/` | `governance.ts`, `dialogue-delegation.ts`, `review-delegation.ts` |
| Agenda, clima e acompanhamento de reunião | `src/application/agenda/` | `day-routine.ts`, `agenda-voice.ts`, `weather-dialogue.ts` |
| Lembretes locais e recorrência | `src/application/reminders/` | `index.ts`, `schedule.ts`, `session.ts` |
| Fila, serviço e importação de reuniões | `src/application/runtime/` | `jobs.ts`, `service.ts`, `meetings.ts` |
| Avaliação das respostas do modelo | `src/application/evaluation/` | `llm-eval.ts` |
| Consulta de reuniões no Yogurt | `src/application/yogurt/` | `read.ts`, `extract.ts`, `voice.ts` |
| SQLite, locks, transações e backup | `src/infrastructure/storage/` | `database.ts`, `repository.ts`, `maintenance.ts` |
| PipeWire, diagnóstico e ativação | `src/infrastructure/audio/` | `audio-hardware.ts`, `wake-command.ts` |
| Navegador IMEX, leitura manual | `src/application/browser/`, `src/infrastructure/browser/` | `azure-read.ts`, `playwright-azure.ts`; CLI `browser.ts` |
| Clientes de modelos | `src/infrastructure/llm/` | `create-provider.ts`, `openai-compatible.ts` |
| Calendar e OAuth | `src/infrastructure/google/` | `calendar.ts`, `oauth.ts` |
| Transporte para Cursor | `src/infrastructure/review/` | `cursor-review.ts`, `analysis-tasks.ts`, `analysis-worker.ts` |
| Catálogo de projetos, agentes e workspaces | `src/domain/discovery.ts`, `src/application/discovery/`, `src/infrastructure/discovery/` | `walk.ts`, `store.ts`, `run.ts`; CLI em `src/cli/discovery.ts` |
| Cliente e socket do Yogurt | `src/infrastructure/yogurt/` | `client.ts`, `paths.ts` |
| Configuração e diretórios locais | `src/infrastructure/` | `config.ts`, `paths.ts` |
| Telemetria opcional | `src/domain/observability.ts`, `src/infrastructure/observability/` | contrato no domínio; OTLP só com `MOAH_OBSERVABILITY_ENABLED=true` |
| Captura, detector, STT, TTS e treino Python | `scripts/voz/` | `escutar.py`, `turno_pedido.py` |
| Limites de dependência | `scripts/architecture/` | `check.mjs`, `legacy-dependencies.json` |
| Testes de comportamento | `tests/` | arquivos por capacidade; `helpers.ts` |

O [mapa de movimentos](movimentos.json) relaciona os caminhos anteriores aos atuais. Relatórios históricos preservam os caminhos da versão que descrevem. Não existem fachadas nos caminhos antigos: imports internos foram atualizados e a compilação limpa `dist` para evitar módulos antigos residuais. A CLI pública e os diretórios privados de dados continuam os mesmos.

## Como adicionar código

1. Localize a capacidade na tabela. Casos de uso ficam no grupo correspondente de `application`; regras sem IO ficam no domínio.
2. Defina um contrato pequeno quando houver uma dependência externa substituível. Passe a implementação explicitamente; use funções e tipos existentes antes de criar classes.
3. Implemente HTTP, SQL, áudio ou processos em `infrastructure`. Faça a montagem em `bootstrap` ou no ponto de entrada existente da CLI.
4. Acrescente teste do comportamento relevante e execute `npm run typecheck` e `npm test`.
5. Não acrescente exceções ao verificador para fazer um código novo passar. Remova as exceções resolvidas no mesmo capítulo.

`LlmProvider` já é uma porta usada pela conversa. `ReviewExecutor`/`ReviewTransport` já permitem substituir o executor de review. `model-resolution.ts` agora mantém o resultado da resolução do provedor independente de sua fábrica concreta.

## Limites e migração

Esta etapa organiza capacidades e estabelece controle de dependências. Ainda não estabelece módulos DDD isolados: há chamadas entre capacidades e 55 imports legados que atravessam os limites desejados ou acoplam aplicação a APIs de plataforma. A lista inclui imports de tipos de configuração; não são 55 defeitos funcionais.

O verificador usa o parser do TypeScript, incluindo imports de tipos, reexports, `require` e `import()`; rejeita dependências novas e exceções antigas já resolvidas. Ele verifica dependências declaradas, não todos os efeitos de execução: `fetch`, acesso global ao processo, ciclos e isolamento entre capacidades ainda precisam de revisão. `node:crypto` permanece permitido para IDs e hashes.

Próximos recortes sugeridos, um por vez:

| Ordem | Problema observado | Critério de fechamento |
| --- | --- | --- |
| 1 | `work-log.ts` conhece SQLite e locks | Casos de uso recebem uma porta de memória; adaptador SQLite mantém os testes de persistência e isolamento |
| 2 | Agenda/clima/Yogurt misturam consulta, configuração e apresentação | Portas de consulta e adaptadores concretos; falhas e respostas existentes preservadas |
| 3 | `voice-dialogue.ts` concentra decisões, persistência e apresentação | Separar transições da sessão, roteamento e armazenamento; mesmos roteiros de conversa |
| 4 | Fila/governança e acompanhamento acessam banco, arquivos e processos | Portas pequenas por efeito, com relógio e executor substituíveis |
| 5 | Python mistura runtime e ferramentas de treino | Separar pacote de áudio de ferramentas offline, preservando comandos e validando o laço real no Debian |

Não abrir essas frentes simultaneamente. O capítulo atual não valida headset, GPU, conta Google nem endpoints reais.

## Cenários de referência

Os documentos a seguir descrevem contratos e evolução; não substituem o mapa atual acima.

- [Voz e modelos](voz.md)
- [Conversa e memória](conversa-memoria.md)
- [Ações e especialistas](acoes-agentes.md)
- [Rotina e interface](rotina-interface.md)
- [Operação](operacao.md)

Preparação do runtime local: `scripts/llm/preparar-local.sh`; composição/verificação em `src/bootstrap/voice-readiness.ts`; descoberta e gravação atômica de configuração em `src/infrastructure/llm/local-runtime.ts`. Os limites arquiteturais não ganharam exceções nesta entrega.

Análise de completude: reconhecimento em `src/domain/completeness.ts`, orquestração no diálogo, envelope em `application/actions/review-delegation.ts` e leitura da referência privada no adaptador Cursor existente. Não cria outra dependência entre camadas. Guia: [completude](../../operacao/completude-us.md).
