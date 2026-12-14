# Estabilização do diálogo por voz do MOAH

## Resultado em 14/12/2026

Na branch `voice-ultron-for-moah`, o Qwen local passou nos **68 cenários de texto** e na **sessão contínua de oito turnos**. A mediana por cenário foi **603 ms** e o p95 foi **884 ms**. Foram usados o interpretador do produto e adaptadores sintéticos para as ações. O teste não abriu o microfone, não acessou uma agenda real e não enviou review à empresa. As medições individuais estão no [registro do Qwen](voice-ultron-qwen.json).

**Bloqueio operacional confirmado.** A CLI do Cursor foi encontrada, mas o diretório de trabalho configurado não existe neste ambiente. O diagnóstico não confirmou autenticação, MCP `devops-imex` ou skill `review-us-imex`. O adaptador evita procurar MCPs de um projeto diferente. Não substituí o workspace, alterei credenciais ou instalei skills. A validação de produção depende do workspace autorizado, da autenticação, da skill e do MCP disponíveis. O teste de completude real também depende da referência privada do executor.

## Histórico e causas

A investigação partiu de `6a26fc0`. A comparação inicial com `origin/main` em `74c51e7` mostrou 0 commits exclusivos da principal e 5 da branch, 10 arquivos, 266 adições e 60 remoções. A continuação preservou `500a970` e `b02e9a6`, já registrados na branch. Os novos commits foram locais. O checkout de observabilidade foi preservado.

- A integração inspirada no OpenUltron já tinha histórico no MOAH, inclusive em `d31922c`. A mudança do Dot em `4faa70a`, integrada em `e9a41ed` e presente em `74c51e7`, documentou ideias. Não havia um terceiro runtime do Dot para integrar.
- A comparação de `ef79737` com `8036750` mostra que o atalho do relógio sobreviveu ao rebase e o trecho de completude se perdeu. `0d34f10` restaurou o trecho e removeu uma restrição no despacho direto. A rota de ferramentas do modelo ainda dependia do domínio da sessão.
- `a367cde` acrescentou a causa de transporte. `8fe0073` retirou o import de `completenessIntent` e manteve a chamada. `6a26fc0` restaurou o import. Não havia marcadores de conflito pendentes. A regressão da suíte inicial foi uma expectativa antiga de fala na ponte Python, com 193 de 194 testes aprovados.
- Antes, o reconhecimento explícito de review e a existência de uma proposta podiam impedir a interpretação semântica. O tratamento por prefixo aceitava respostas com ressalvas. O parser de fala incerta e o diálogo geral tinham contratos diferentes. Uma mesma solicitação podia seguir por análise direta, proposta local ou consulta ao catálogo de contexto.
- Um número fragmentado podia ser reduzido ao último grupo. A normalização de entidade agora reconhece rótulos, agrupamento de milhares, links e listas. A verificação cruza os alvos com a fala e recusa lotes incompletos ou ambíguos. Uma correção cria outra proposta.
- O erro de conexão original não pôde ser atribuído a uma indisponibilidade específica. Um teste HTTP bem-sucedido hoje não explica uma falha passada. A ponte Python descartava `codigoTransporte`. Também havia uma ambiguidade distinta no Cursor, em que um diretório inexistente produzia o mesmo erro de processo que um executável ausente.

## O que a referência faz

A leitura direta de [OpenUltron](https://github.com/codeWithNitish01/OpenUltron) foi feita em 12/12/2026. Os identificadores abaixo são prefixos dos hashes dos arquivos consultados. O projeto usa Apache-2.0. A implementação TypeScript foi escrita para o MOAH, sem importar código ou dependências da referência.

| Área | Evidência na referência | Decisão no MOAH |
| --- | --- | --- |
| Captura e fala | [ultron_desktop.py](https://github.com/codeWithNitish01/OpenUltron/blob/main/src/ultron/ultron_desktop.py), `30557365`. Ears usa Whisper pequeno para ativação, energia adaptativa, áudio anterior ao disparo e janela de continuidade. Mouth separa síntese e reprodução em filas, com cancelamento por geração. | Preservar openWakeWord, verificador, Whisper, Piper e alternativa espeak. Fechar o microfone durante TTS. Medir as etapas separadamente. |
| Conversa e histórico | O cliente desktop envia até 12 mensagens e usa identificador fixo de desktop. O servidor tem outros mecanismos de sessão. | Arquivo temporário por sessão, até 12 mensagens armazenadas e 8 recentes para respostas abertas. A classificação usa uma indicação curta do assunto. Nova sessão ou troca do domínio de origem não reutiliza a proposta. |
| Intenções, ferramentas e erros | [ultron_brain.py](https://github.com/codeWithNitish01/OpenUltron/blob/main/src/ultron/server/ultron_brain.py), `ab48dd25`. O fluxo `reply_stream` combina comandos rápidos, correção de fala, aprovação guardada por conversa, busca prévia de dados, chamadas de ferramentas e interpretação de texto alternativo. Pode usar até 12 rodadas e recorrer a modelo local sem ferramentas antes do primeiro trecho de resposta. | O Qwen local classifica e propõe. A aplicação vincula a aprovação, valida os dados e seleciona os adaptadores. Uma reparação do contrato é permitida antes dos efeitos. Não há migração para nuvem nem incentivo para repetir uma ação narrada. |
| Orquestração e latência | [orchestrator.py](https://github.com/codeWithNitish01/OpenUltron/blob/main/src/ultron/agents/orchestrator.py), `3e525331`. Orquestrador genérico com bloqueios, proteção de laço, compressão e paralelismo opcional. O desktop consome texto em fluxo e separa frases. | O MOAH aguarda o JSON completo para validar o pedido. A fila de análises permite continuar falando durante a execução do Cursor. Streaming de fala e interrupção por voz durante TTS continuam pendentes. |

## Fluxo implementado

1. O adaptador Python controla ativação, captura e STT. O processo chama `voz pedido` com a transcrição e a sessão privada. A chamada avulsa usa o mesmo `executeDialogueTurn`.
2. O domínio normaliza entidades. Atalhos inequívocos como o relógio exato e a despedida continuam locais. A simulação `VoiceSession` permanece como ferramenta de teste. O modo sem provedor tem escopo conservador em `offline-requests.ts`.
3. O classificador recebe a fala e metadados mínimos. O modelo escolhe uma intenção de um conjunto explícito em português. Pedidos de análise e confirmações passam por uma verificação semântica adicional. Perguntas sobre capacidade distinguem o tipo de integração. As respostas abertas recebem histórico limitado e catálogo. Não se oferece nenhuma ferramenta diretamente ao modelo.
4. O código vincula o aceite à proposta ativa, objetivo, domínio IMEX, escopo de análise, IDs e validade de cinco minutos. Alvo alterado, recusa, hesitação ou assunto novo não autorizam envio. O número máximo é dez US por lote. A duplicidade é controlada por objetivo e US na sessão. Os pedidos de repetição pelo modelo exigem nova aprovação.
5. A aplicação usa o mesmo despacho de análises nos caminhos com e sem provedor. A sessão pessoal pode solicitar a análise IMEX. O executor recebe apenas identificador de execução, US, domínio, escopo e, quando necessário, objetivo. O Cursor mantém as regras da empresa. O adaptador continua em modo `ask` com instruções de somente análise. Não houve prova contra o MCP real de que todas as permissões remotas são somente leitura.
6. Com `--dialogo`, o adaptador guarda tarefas sob `imex/analises`, com diretório criado em 0700 e arquivos em 0600. Um processo por tarefa usa reserva exclusiva. A voz distingue fila local, resposta validada, falha e acompanhamento interrompido. Uma reserva perdida não causa reenvio automático. Sem arquivo, a chamada aguarda o relatório. O resultado corporativo é apresentado sem copiar seu conteúdo para o histórico pessoal.
7. A consulta de agenda guarda data e contexto. Trocar apenas a empresa preserva a data. Um nome duvidoso pede esclarecimento. O domínio da sessão é o padrão e a lista `MOAH_VOICE_AGENDA_DOMAINS` é uma autorização opcional do operador. O conector Google só conhece contas separadas de IMEX e pessoal. Aluai pode ser reconhecida, mas permanece indisponível. Nunca se seleciona outra conta como substituta.
8. A síntese devolve a fala e a sessão continua. O encerramento limpa a sessão, sem cancelar tarefas em execução. O armazenamento de relatórios ainda requer política operacional de retenção. Não há garantia de execução única entre processos concorrentes independentes usando o mesmo arquivo de sessão.

## Contrato e investigação do Qwen

O ensaio inicial reutilizou o cliente compilado, o prompt, o histórico e o payload de interpretação do MOAH, com `json_object` e `reasoning_effort=none`. O replay forçou a rota geral em casos que o código antigo podia interceptar antes do modelo. As respostas foram JSON válido, mas inadequado à intenção.

| Entrada sintética | Decisão no replay inicial | Tempo |
| --- | --- | ---: |
| Capacidade de code review | Recuperar contexto IMEX | 4.278 ms |
| US fragmentada | Recuperar contexto IMEX | 752 ms |
| Confirmação natural | Recuperar IMEX e propor ferramenta review | 684 ms |
| Continuação da agenda na Aluai | Recuperar contexto Aluai | 448 ms |

Não foi possível reproduzir o JSON exato da falha histórica. A saída estruturada usa [JSON Schema no Ollama](https://docs.ollama.com/capabilities/structured-outputs), `response_format.type=json_schema`, temperatura zero e validação local. O parser rejeita prosa misturada ao JSON, campos extras, tipos incorretos, chamadas de ferramenta e planos incompatíveis. O adaptador ainda lê os contratos anteriores conhecidos para compatibilidade. Uma falha de inferência não autoriza o pedido por um segundo interpretador.

A primeira versão com plano amplo passou em 38/64. A separação entre intenção, verificação e parâmetros elevou o resultado para 53/64, 60/64, 62/64 e 64/64 em rodadas de desenvolvimento. O acréscimo de quatro casos revelou uma pergunta sobre IMEX confundida com capacidade geral. A sessão longa também mostrou interferência das tarefas em segundo plano na seleção da agenda. A classificação passou a receber apenas a presença de tarefas quando o usuário não nomeia um domínio. Consultar a IMEX não pressupõe intenção de review.

## Evidências de fechamento

| Verificação | Resultado |
| --- | --- |
| Node.js, tipo e compilação | v22.23.3. `npm run typecheck` e `npm run build` passaram |
| Arquitetura | `npm run check:architecture` passou com 54 dependências legadas. `npm run test:architecture` passou nos 3 testes |
| `npm test` | 279 testes de comportamento aprovados, sem falhas, pulos ou cancelamentos. Inclui os 68 cenários simulados, sessão persistida, testes de regressão e isolamento |
| Python do runtime de voz | `scripts/voz/test_diagnostico_modelo.py` passou nos 3 testes. `scripts/voz/test_sessao_conversa.py` retornou `ok` |
| Serviço e HTTP | `systemctl --user status moah-llm.service` ativo. GET `/api/tags` e `/v1/models` retornaram 200. O cliente completou POST em `/v1/chat/completions` |
| `npm run moah -- voz diagnostico` | `pronto=true` com `openai-compatible` e `qwen3.5:9b`. Nenhuma configuração gravada |
| `npm run moah -- review contexto` | CLI disponível. Diretório ausente, autenticação sem confirmação, MCP e skill indisponíveis para o diagnóstico. `reviewReal nao` |
| `npm run validar-dialogo` | **68/68, 100%** no corpus sintético com Qwen real. Mediana 603 ms, p95 884 ms, máximo 1.146 ms. 22 cenários com uma inferência e 46 com duas |
| Oito turnos adicionais | Capacidade, lote, confirmação, agenda de hoje, amanhã, Aluai bloqueada, estado dos dois reviews e despedida. Foram verificados dois resultados sintéticos, duas consultas de calendário e sessão vazia no fim |

Os 68 casos abrangem 19 categorias. Os testes verificam a etapa entendida e os efeitos observados, incluindo número, objetivo, quantidade de delegações e ausência de efeitos em dúvida. O teste de oito turnos usa a persistência real, lançador simulado, respostas falsas de calendário e executor substituto. Não exercitou o processo real do Cursor.

O tempo medido vai da entrada de texto à resposta da aplicação, com os adaptadores de teste. Não inclui áudio nem o custo real do Cursor. Na rodada anterior, o primeiro cenário demorou 17.222 ms após reinício do serviço. É compatível com carga inicial dos pesos, sem comprovação isolada da causa. A taxa no corpus usado durante o ajuste não estima desempenho em falas inéditas, ruído, outros modelos ou versões de servidor.

## Diagnóstico e reprodução

Com `MOAH_DIALOGUE_DIAGNOSTICS=1`, o evento `dialogo` informa decisão, intenção, contexto, ferramenta, confirmação, interpretação, execução e duração. A ponte preserva `codigoTransporte`. Os eventos `audio` separam síntese e reprodução. O evento `turno_voz` mede transcrição, processo da CLI, fala e total desde o início do STT. Não some a CLI com as etapas internas contidas nela. Os eventos de diagnóstico de diálogo excluem transcrição, credenciais e conteúdo de relatórios. O console interativo de voz continua exibindo o pedido e a resposta.

| Categoria | Interpretação |
| --- | --- |
| `conexao` | `ECONNREFUSED` indica conexão recusada. `ECONNRESET` ou `UND_ERR_SOCKET` indicam interrupção. Ausência de código não identifica a causa |
| `timeout`, `cancelado` | Prazo excedido, inclusive leitura do corpo, ou cancelamento |
| `autenticacao_401`, `autenticacao_403`, `http_NNN` | O servidor respondeu com rejeição ou falha HTTP |
| `resposta_invalida` | Envelope ou JSON HTTP inválido |
| `contrato_invalido` | Conteúdo do modelo fora do contrato após o limite de reparação |
| `falha_inferencia`, `falha_interna` | Exceção não classificada durante a inferência ou falha na aplicação |

Para reproduzir sem abrir o microfone, execute na branch de voz com Node 22 e o Ollama local.

```bash
npm run typecheck
npm run check:architecture
npm run test:architecture
npm run build
npm test
npm run validar-dialogo
npm run moah -- voz diagnostico
npm run moah -- review contexto
systemctl --user status moah-llm.service --no-pager -n 0
```

Para testar a fala manualmente, use o comando abaixo. Ele abre o microfone. Diga “MOAH”, “Você consegue revisar algumas US?”, “Que horas são?” e “Obrigado”. Para verificar o fluxo de análise sem acionar integrações, use o corpus acima. Números e confirmações no laço real podem iniciar tarefas corporativas quando o executor estiver pronto.

```bash
MOAH_DIALOGUE_DIAGNOSTICS=1 npm run moah -- voz uso
```

## Arquivos e rastreabilidade

O [relatório de execução](../../cursror-dev/execucoes/2026-12-14-voz-dialogo.md) registra o pedido e os commits. A relação abaixo cobre o código e os testes desde `6a26fc0`, incluindo a primeira implementação preservada. O próprio diagnóstico, seu JSON, a retomada, o registro de ideias, o mapa de código e os guias de voz, completude e review complementam a entrega.

- [`package.json`](../../package.json)
- [`scripts/architecture/legacy-dependencies.json`](../../scripts/architecture/legacy-dependencies.json)
- [`scripts/llm/validar-dialogo.mjs`](../../scripts/llm/validar-dialogo.mjs)
- [`scripts/voz/pedido_cli.py`](../../scripts/voz/pedido_cli.py)
- [`scripts/voz/sintese_pipewire.py`](../../scripts/voz/sintese_pipewire.py)
- [`scripts/voz/test_diagnostico_modelo.py`](../../scripts/voz/test_diagnostico_modelo.py)
- [`scripts/voz/test_turno_escuta.py`](../../scripts/voz/test_turno_escuta.py)
- [`scripts/voz/turno_pedido.py`](../../scripts/voz/turno_pedido.py)
- [`src/application/actions/dialogue-delegation.ts`](../../src/application/actions/dialogue-delegation.ts)
- [`src/application/actions/review-delegation.ts`](../../src/application/actions/review-delegation.ts)
- [`src/application/conversation/dialogue-context.ts`](../../src/application/conversation/dialogue-context.ts)
- [`src/application/conversation/dialogue-intents.ts`](../../src/application/conversation/dialogue-intents.ts)
- [`src/application/conversation/dialogue-interpreter.ts`](../../src/application/conversation/dialogue-interpreter.ts)
- [`src/application/conversation/dialogue-state.ts`](../../src/application/conversation/dialogue-state.ts)
- [`src/application/conversation/utterance-interpretation.ts`](../../src/application/conversation/utterance-interpretation.ts)
- [`src/application/voice/offline-requests.ts`](../../src/application/voice/offline-requests.ts)
- [`src/application/voice/voice-dialogue.ts`](../../src/application/voice/voice-dialogue.ts)
- [`src/cli/voz.ts`](../../src/cli/voz.ts)
- [`src/domain/completeness.ts`](../../src/domain/completeness.ts)
- [`src/domain/dialogue-actions.ts`](../../src/domain/dialogue-actions.ts)
- [`src/domain/llm.ts`](../../src/domain/llm.ts)
- [`src/domain/review.ts`](../../src/domain/review.ts)
- [`src/domain/speech-text.ts`](../../src/domain/speech-text.ts)
- [`src/domain/work-item-entities.ts`](../../src/domain/work-item-entities.ts)
- [`src/infrastructure/llm/openai-compatible.ts`](../../src/infrastructure/llm/openai-compatible.ts)
- [`src/infrastructure/llm/simulator.ts`](../../src/infrastructure/llm/simulator.ts)
- [`src/infrastructure/review/analysis-tasks.ts`](../../src/infrastructure/review/analysis-tasks.ts)
- [`src/infrastructure/review/analysis-worker.ts`](../../src/infrastructure/review/analysis-worker.ts)
- [`src/infrastructure/review/cursor-review.ts`](../../src/infrastructure/review/cursor-review.ts)
- [`tests/completeness.test.ts`](../../tests/completeness.test.ts)
- [`tests/contextual-dialogue.test.ts`](../../tests/contextual-dialogue.test.ts)
- [`tests/fixtures/voice-conversations.ts`](../../tests/fixtures/voice-conversations.ts)
- [`tests/review.test.ts`](../../tests/review.test.ts)
- [`tests/voice-dialogue.test.ts`](../../tests/voice-dialogue.test.ts)
- [`tests/voice-readiness.test.ts`](../../tests/voice-readiness.test.ts)
- [`tests/voice-scenario-runner.ts`](../../tests/voice-scenario-runner.ts)
- [`tests/voice-session-scenario.ts`](../../tests/voice-session-scenario.ts)
- [`tests/voice-stabilization.test.ts`](../../tests/voice-stabilization.test.ts)
- [`tests/weather-dialogue.test.ts`](../../tests/weather-dialogue.test.ts)
