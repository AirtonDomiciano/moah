# Ideias e backlog

Atualizado em 07/12/2026. Os módulos 01 a 10 permanecem o roadmap original. O primeiro módulo utilizável está em [MOAH-043](#moah-043--assistente-de-rotina-imex), com seis capítulos. O prompt 00 entregou a CLI de memória de trabalho. O prompt 11 entrega a conversa de leitura sobre essa memória, com simulador e sem modelo real validado.

| ID | Responsabilidade | Prioridade / destino |
| --- | --- | --- |
| MOAH-001 | Serviço local contínuo e retomada após reinício | MVP, módulo 01 |
| MOAH-002 | Inferência local usando GPU; política para jogos | MVP, módulo 02 |
| MOAH-003 | Gmail e calendário com acesso inicial de leitura | MVP, módulo 03 |
| MOAH-004 | Avisos de calls, mudanças e conflitos | MVP, módulo 04 |
| MOAH-005 | Memória compartilhada entre ferramentas | Módulo 05 |
| MOAH-006 | Diretor e CTOs Imex / Aluai | Módulo 06 |
| MOAH-007 | Rotina organizada de Tech Leader | Módulo 07 |
| MOAH-008 | Integração PRAN, voz substituível e wake word existente | Módulo 08 |
| MOAH-009 | Painel de estado e controle | Módulo 09 |
| MOAH-010 | Sala virtual e possível Meta Quest 3 | Módulo 10, exploração |
| MOAH-011 | Avaliar Notion como fonte de conhecimento | Após módulo 05 |
| MOAH-012 | Avaliar ideias do claude-mem sem assumir compatibilidade | Após módulo 05 |
| MOAH-013 | Registrar e versionar novas ideias continuamente | Processo em AGENTS.md |

## Decisões abertas

- RTX 5070 de 12 GB informada; qual CPU, RAM total e limite de uso durante jogos?
- Qual modelo/runtime oferece qualidade suficiente na máquina?
- Qual conta e calendário serão usados? Não registrar endereço privado aqui.
- Qual canal deve receber lembretes e qual antecedência? Sugestão inicial configurável: 15 e 5 minutos.
- Quais ações o MOAH poderá executar automaticamente?
- Onde serão mantidas memórias privadas e seus backups?
- Quais interfaces existem no PRAN e nos agentes de empresa?
- Como alertar se o computador estiver desligado?

## Regra de atualização

Para cada nova ideia, acrescentar ID, data, origem, estado, módulo responsável e próximos passos. Atualizar itens existentes quando a ideia refinar uma responsabilidade já documentada. Não marcar um recurso como pronto só porque seu prompt foi escrito.


## Registro de 28/10/2026

Origem de todos os itens: pedidos explícitos de Airton na conversa de definição do MOAH. Estado: planejado. Propostas de implementação detalhadas nos documentos vinculados; nenhuma tarefa foi executada por registrar a ideia.

| ID | Responsabilidade | Módulo / próximo passo |
| --- | --- | --- |
| MOAH-014 | Launcher separado, busca no SSD e grupos no Cursor | Extensão de ferramentas; catálogo e contrato da issue #1 |
| MOAH-015 | Especialistas guardam detalhes; MOAH recebe resumo e referências | 05–06; contrato em docs/arquitetura/agentes-e-memoria.md |
| MOAH-016 | Início do dia: saudação, urgências, calls e ponto de retomada | 04–07–09; definir fontes e evento de saudação |
| MOAH-017 | Convite proativo ao inglês, adiamento e cancelamento | 04–08; persistir estados e preferências |
| MOAH-018 | Histórico detalhado de estudo e resumo de evolução | 05–08; verificar interface real do PRAN |
| MOAH-019 | Review de US, bot existente e publicação no Azure | 06–07; transporte da análise na CLI em 03/12/2026, review real ainda não enviado. Relatos: [2026-12-03-001](cursror-dev/execucoes/2026-12-03-001-review-us-imex-leitura.md) e [2026-12-03-002](cursror-dev/execucoes/2026-12-03-002-review-delegacao.md) |
| MOAH-020 | Agente de diagnóstico e consumo do PC/MOAH | 02–09 + extensão; coletor leve e sugestões |
| MOAH-021 | Controle de música, player, playlists e volume | Extensão; identificar serviço e adaptador |
| MOAH-022 | Personalidade, iniciativa e autonomia configuráveis | 05–06–09; preferências explícitas |
| MOAH-023 | Retomada, deduplicação e relatórios de tarefas longas | 01–06; persistir checkpoints e efeitos |
| MOAH-024 | Check-in opcional em inglês no cotidiano | 08; idioma e correções ajustáveis |

Evolução de MOAH-006: hierarquia CEO/Diretor/CTOs/especialistas detalhada. Evolução de MOAH-002: hardware agora conhecido, RTX 5070 de 12 GB; controlar contexto e simultaneidade em vez de presumir que agentes separados reduzem VRAM.

Referências: [visão](docs/produto/visao.md), [processos](docs/produto/exemplos.md), [contratos](docs/arquitetura/agentes-e-memoria.md), [roadmap](docs/produto/roadmap.md) e issue #2. A prioridade inicial de serviço e agenda permanece; a ordem dos fluxos avançados ainda será escolhida.


## MOAH-025 — Parceria como referência de personalidade

- **Data:** 28/10/2026.
- **Origem:** pedido explícito de Airton: “quero meio que vc seja o MOAH”, confirmado após esclarecimento.
- **Estado:** planejado.
- **Responsabilidade:** módulos 05, 06, 08 e 09; memória, interlocução e preferências.
- **Objetivo:** levar o modo de colaboração desta conversa ao Linux: naturalidade, continuidade, iniciativa configurada, capacidade de questionar e acompanhamento de tarefas.
- **Próximos passos:** definir perfil de comportamento editável; selecionar contexto autorizado para importação; validar continuidade e personalidade sem confundir modelo, sessão e memória.
- **Referência:** [visão do produto](docs/produto/visao.md).


## Atualização de foco — 28/10/2026

Origem: pedido explícito de Airton para começar pelo MOAH por sua transição para Tech Lead. Estado: planejado.

| ID | Responsabilidade | Módulo / próximo passo |
| --- | --- | --- |
| MOAH-026 | Registro transversal de atividades, reuniões, decisões e ações por agente | Recorte manual na CLI do prompt 00, testado; memória compartilhada e correção continuam no módulo 05 |
| MOAH-027 | Primeiro ciclo útil de Tech Lead: início do dia e fechamento com checkpoint | Recorte de 27/11 em [MOAH-043](#moah-043--assistente-de-rotina-imex); o restante de 01, 03–07 continua depois |

Refinamentos: MOAH-015 passa a valer para todos os domínios; MOAH-016 usa checkpoints e fontes atuais; MOAH-019 é o primeiro especialista profissional proposto após a base.

Próximos passos: serviço e persistência; entrada manual de atividades e notas; consulta de pendências e retomada; agenda; fechamento do dia; mapear bot de review. A ordem técnica detalhada deve respeitar dependências sem exigir todos os módulos para registrar a primeira nota. Voz/música ficam após essa base.

MOAH é o software próprio; modelos/runtimes são substituíveis. Avaliar candidatos na máquina, sem tratar sugestão de modelo como decisão. Não iniciar treinamento do zero. Ver [roadmap](docs/produto/roadmap.md) e [visão](docs/produto/visao.md).

## MOAH-028 — Base de engenharia e trilha de desenvolvimento

- Data: 28/10/2026. Origem: pedido de Airton por prompts/decisões organizados e descrição da estrutura imex-arch.
- Estado: prompt 00 executado em 28/10/2026. A CLI de memória de trabalho está implementada e testada. Módulos 01 e 05 seguem planejados. Relatório: [execuções](cursror-dev/execucoes/2026-10-28-001-prompt-00.md).
- Núcleo: Node.js/TypeScript conforme ADR 0001. Primeira entrega: CLI com memória de trabalho persistente, recorte de 01/05.
- Estrutura: docs e categorias 00–09, ADRs em docs/arquitetura/decisoes; prompts em cursror-dev e relatórios em execucoes.
- Próximo passo: revisar o diff da CLI e decidir o commit. Serviço contínuo e agenda ficam para os módulos seguintes, um por vez.
- Agentes reunidos por Airton na pasta Agents: cadastrar individualmente caminho/capacidade, sem iniciar todos.

## MOAH-029 — Documentação simples por responsabilidade

Data: 28/10/2026. Origem: pedido de Airton. Estado: organização documental entregue. Quatro áreas em docs: produto, arquitetura, desenvolvimento e operacao. ADR 0004 substitui a organização anterior. Preservar prompts, execuções e decisões; não alterar código nesta entrega.

## MOAH-030 — Conversa por texto sobre a memória existente

- Data: 29/10/2026. Origem: pedido explícito de Airton. Estado: entregue no recorte de leitura, com simulador testado e modelo real pendente.
- Responsabilidade: perguntar sobre pendências, resumo de uma data explícita e último checkpoint, no domínio escolhido na sessão.
- Módulo: apoio ao uso da memória do prompt 00. Não conclui inferência GPU (módulo 02), serviço (01) nem memória compartilhada (05).
- Próximo passo: quando um motor local estiver configurado, apontar endereço e modelo e registrar a validação real. Voz, agenda, escrita por IA e delegação continuam fora desta entrega. Guia em [docs/operacao/conversa.md](docs/operacao/conversa.md).

## MOAH-031 — Conhecimento visual com Obsidian e Graphify

Data: 29/10/2026. Origem: pedido explícito de Airton. Estado: decisão documentada, implementação pendente. Exportar notas Markdown vinculadas e idempotentes por domínio para Obsidian; manter SQLite como fonte estruturada. Avaliar Graphify em prova de conceito isolada, com fontes selecionadas e verificação de envio a APIs. Primeira exportação unidirecional, preservando notas manuais. [ADR 0006](docs/arquitetura/decisoes/0006-obsidian-e-graphify.md).

## MOAH-032 — Validar a conversa com um modelo local

- Data: 29/10/2026. Origem: pedido explícito de Airton. Estado: escolha registrada; download do Ollama e de `qwen3.5:9b` aguardando autorização. Em 01/11/2026 o critério automático da avaliação foi corrigido; a execução com modelo real continua pendente.
- Responsabilidade: medir a conversa de leitura do prompt 11 num endpoint local, com registros sintéticos.
- O candidato Qwen3.5-9B quantizado não é obrigatório. A reserva, se a VRAM medida não comportar o pacote de 7,6 GB, é uma variante menor da mesma família.
- Próximo passo: autorizar o download para `/media/projetos/models/ollama` e executar `npm run validar-llm`. A aprovação automática não substitui a revisão humana. Obsidian, Graphify, voz, agenda e escrita por IA ficam para entregas seguintes. Relatório do critério: [prompt 13](cursror-dev/execucoes/2026-11-01-001-prompt-13.md).

## MOAH-033 — Políticas de acesso e aprovação de ações

Data: 01/11/2026. Origem: pedido explícito de Airton por regras claras, inclusive no Windows. Estado em 02/11/2026: primeira camada executável testada no prompt 14. A conversa segue somente leitura. Escrita por IA, shell, conectores, voz e sandbox do sistema operacional continuam ausentes. A inspeção do modelo local foi repetida e o download segue sem autorização. Fonte: [segurança](docs/desenvolvimento/seguranca/README.md) e [guia](docs/operacao/governanca.md). Próximo passo: autorizar o download do Ollama ou uma ferramenta com efeito real em diretório temporário. Esta decisão não configura Cursor nem permissões do SO.

## MOAH-034 — Rotina local de Tech Lead

Data: 02/11/2026. Origem: pedido explícito de Airton. Estado naquele dia: recorte local testado no prompt 15; modelo real e calendário real bloqueados. Entregue volume com verificação de montagem e UUID, backup SQLite, fila persistente, agenda sintética e importação de transcrição em texto. A leitura da agenda Google da Imex passou a ser o capítulo 1 de [MOAH-043](#moah-043--assistente-de-rotina-imex). A agenda sintética deste item continua outra fonte. Fonte: [prompt 15](cursror-dev/15-rotina-tech-lead.md).


## MOAH-035 — Referências do Pestinha para contexto e presença no desktop

Data: 03/11/2026. Origem: pedido explícito de Airton para levantamento e separação entre agora e futuro. Responsabilidades: arquitetura, contexto do computador, interface e segurança. Estado: avaliação documentada; sem adoção de código, instalação ou captura. Proposta: estudar agora separação de camadas, adaptadores, pausa e memória isolada; priorizar validação do prompt 15, modelo real, agenda e serviço. Sensores reais, painel, avatar e personalidade ficam para etapas posteriores. Rede spiking não substitui LLM e aprendizado não muda permissões. Fonte: [levantamento](docs/arquitetura/avaliacao-pestinha.md).

## MOAH-036 — Voz ativada pelo nome MOAH

Data: 03/11/2026. Origem: pedido explícito de Airton. Estado: em 23/11/2026 o laço acústico em modo teste no JBL foi relatado como funcional depois da presença de fala e da captura do pedido. O verificador continua `validado: false`. A fala duplicada está em MOAH-040, sem correção. A ativação não autoriza ações e a conversa segue somente leitura. Fonte: [voz](docs/operacao/voz.md).

## MOAH-037 — Treinar um detector da pronúncia MOAH

Data: 03/11/2026. Origem: proposta técnica depois da prova de hardware. Responsabilidade: voz. Estado: experimental permanece em uso; candidato com janelas da escuta (`49ac8909…` + `.pt`) em 08/11/2026: 8/8 na 03 e falsos de fala 7@0,95 (baseline `f5d9784…` tinha 48); saudação 0/9; música/ambiente ainda altos; sessão 04 fechada. O verificador atual não tem 8/8 na sessão 03 (`limiarCalibrado` 0,8 com 7/8; `limiarOperacional` null; `validado: false`) e a sessão 04 não entra no ajuste desse limiar. Os resultados da 03 não são o teste final.


## MOAH-038 — Chamada e pedido na mesma frase

- **Data:** 23/11/2026.
- **Origem:** pedido explícito de Airton nesta conversa.
- **Estado:** planejado; comportamento completo e integração com agenda ainda dependem de implementação e validação.
- **Responsabilidade:** módulo 08 (voz e sessão), módulo 03 (consulta de calendário) e módulo 04 (agenda). Contrato de voz: [voz e ciclo de modelos](docs/arquitetura/estrutura/voz.md).
- **Exemplo desejado:** “Moah, quero que me fale quais são nossas reuniões hoje.” → consulta a agenda autorizada → “Airton, hoje nossas reuniões são…” com os compromissos reais retornados pela fonte.
- **Comportamento:** reconhecer a chamada e preservar o pedido completo na mesma fala; transcrever e executar a consulta disponível sem exigir repetição após “Estou aqui”. Quando houver pedido junto, responder diretamente; quando houver apenas “Moah”, saudar e aguardar o pedido.
- **Separação da chamada:** considerar variantes de transcrição como “Moa” e “Boa” no contexto da ativação, sem substituir palavras indiscriminadamente no pedido nem aceitar qualquer frase iniciada por “boa”. A política de ativação precisa continuar distinguindo chamadas de conversas comuns.
- **Próximos passos:** estabilizar captura e confirmação atuais; validar preservação do começo e fim da fala e a separação entre nome e pedido; depois integrar consulta de agenda somente leitura pelo catálogo/política existentes, respeitando domínio, calendário e fuso configurados. Informar fonte indisponível ou ausência de reuniões sem inventar compromissos.
- **Critérios de aceite futuros:** chamada isolada; chamada com pedido contínuo; pequena pausa entre nome e pedido; nenhuma perda ou duplicação de palavras; sem executar duas vezes; resposta de agenda baseada na fonte autorizada. Não considerar este registro uma autorização para conectar contas ou alterar compromissos.


## MOAH-039 — Manter a voz de quem iniciou o pedido

- **Data:** 23/11/2026.
- **Origem:** pedido explícito de Airton: ao iniciar a fala, acompanhar sua voz e não incorporar uma segunda pessoa que fale depois.
- **Estado:** planejado; avaliação técnica e validação no ambiente real pendentes.
- **Responsabilidade:** módulo 08, captura, identificação de locutor e sessão de voz. Contrato: [voz e ciclo de modelos](docs/arquitetura/estrutura/voz.md).
- **Comportamento desejado:** após uma chamada aceita, vincular temporariamente o turno ao locutor que a iniciou; evitar incorporar falas de outra pessoa ao pedido ou trocar de interlocutor automaticamente. Encerrar o vínculo ao finalizar, cancelar ou expirar a sessão.
- **Distinção:** VAD detecta presença de fala, não quem fala. Avaliar comparação de características de voz (embeddings de locutor) e segmentação por locutor. Uma chamada curta como “Moah” pode não conter áudio suficiente para uma referência confiável; não assumir que a primeira voz seja Airton.
- **Escopo opcional futuro:** perfil de voz cadastrado explicitamente por Airton para aceitar chamadas da sua voz. Este perfil é diferente de acompanhar o locutor inicial de qualquer sessão e deve ser configurável.
- **Falas simultâneas:** separar a voz desejada de uma mistura é uma capacidade adicional, não garantida pela identificação de locutor. Se houver sobreposição ou incerteza, não executar pedido misturado; pedir repetição ou cancelar o turno conforme política definida.
- **Próximos passos:** estabilizar ativação e captura; avaliar solução local compatível com Debian e latência medida; comparar locutor inicial, troca de pessoa e sobreposição antes de escolher modelo ou dependência. Manter amostras e perfis privados fora do Git e permitir excluir eventual cadastro.
- **Critérios de aceite futuros:** Airton chama e continua; outra pessoa fala depois; pausa e retomada da mesma pessoa; duas vozes simultâneas; TV ou reprodução ao fundo; chamadas curtas e variação de distância/volume. Medir aceitação indevida, rejeição da voz desejada e latência. Identificação vocal não concede autorização para ações nem substitui a política existente.


## MOAH-040 — Acompanhar relato de fala duplicada

- **Data:** 23/11/2026.
- **Origem:** relato explícito de Airton após teste no JBL: “deu boa, só que ele falou duas vezes”.
- **Estado:** observação para acompanhamento; uma ocorrência em 23/11. O capítulo de uso diário em 25/11 não abriu o headset e não investigou a duplicação. Investigar se a fala duplicada voltar. Não valida o verificador (`validado: false`).
- **Responsabilidade:** módulo 08, sessão e reprodução de voz.
- **Contexto:** teste do fluxo acústico em modo teste, limiar do verificador 0,95, após ajuste da captura do pedido e retirada de diagnóstico detalhado do console. Airton informou que o fluxo funcionou, mas houve duas falas.
- **Evidência disponível:** relato do usuário. Ainda não foi identificado se repetiu a saudação, a resposta ou se foram falas diferentes; não há log ou WAV associado a esta ocorrência.
- **Próximo passo se recorrer:** registrar o que foi dito nas duas falas e correlacionar os estados da mesma tentativa; verificar duplicação na síntese/reprodução, execução repetida ou nova ativação após a saída de áudio, sem assumir a causa.


## MOAH-041 — Escolher a voz falada padrão

- **Data:** 25/11/2026.
- **Origem:** pedido explícito de Airton para melhorar a voz falada, depois que o primeiro uso no JBL funcionou.
- **Estado:** decidido por Airton em 25/11/2026. A voz do laço é a Faber, gravada em `config.json` como `voz.sintese`. O espeak permanece como alternativa se o Piper falhar e em `moah voz ouvir --voz espeak`.
- **Responsabilidade:** síntese e reprodução. Não altera ativação, captura, STT, pedidos nem lembretes.
- **O que ouvir:** `moah voz ouvir --voz espeak|faber|cadu`. Detalhe em [voz](docs/operacao/voz.md).


## MOAH-042 — Contas do assistente de voz

- **Data:** 25/11/2026.
- **Origem:** pedido explícito de Airton para integrar Google Agenda/Gmail, WhatsApp e Discord, com conversa em canal de voz no futuro.
- **Estado:** a leitura da agenda Google segue no capítulo 1 de [MOAH-043](#moah-043--assistente-de-rotina-imex). Gmail, Discord, WhatsApp e envio de mensagens continuam neste item, fora desse módulo.
- **Responsabilidade:** conectores e voz. A voz Faber e o `voz uso` permanecem.
- **Próximas etapas:**
  - Gmail: leitura e resumo primeiro; envio em etapa separada.
  - Discord: bot próprio por texto e, depois, canal de voz.
  - WhatsApp: avaliar a integração apropriada ao uso pessoal antes de implementar.
  - Envio de mensagens: mostrar destinatário e conteúdo e pedir confirmação antes do envio, nesta primeira versão.

## MOAH-043 — Assistente de rotina Imex

- **Data:** 27/11/2026.
- **Origem:** pedido explícito de Airton para registrar o primeiro módulo a partir do levantamento do mesmo dia.
- **Estado:** planejado como módulo. Os capítulos abaixo herdam o que já está no código e separam teste automático de relato no JBL. Fonte: [retomada](docs/retomada.md).
- **Responsabilidade:** rotina falada da Imex. Não conclui os módulos 01 a 10.
- **Issues já abertas:** a visão ampla continua na [issue #2](https://github.com/AirtonDomiciano/moah/issues/2). O código de lembrete publicado está no PR da [issue #9](https://github.com/AirtonDomiciano/moah/issues/9), fechada. A [issue #3](https://github.com/AirtonDomiciano/moah/issues/3) permanece o agente de reuniões e fica fora destes capítulos.
- **Fora deste módulo:** Gmail, WhatsApp, Discord e envio, que seguem em [MOAH-042](#moah-042--contas-do-assistente-de-voz) e na parte de Gmail de MOAH-003; especialistas (MOAH-006, MOAH-015 e MOAH-019); reconhecimento de locutor ([MOAH-039](#moah-039--manter-a-voz-de-quem-iniciou-o-pedido)); avatar ([MOAH-035](#moah-035--referências-do-pestinha-para-contexto-e-presença-no-desktop)); retreino dos modelos de ativação ([MOAH-037](#moah-037--treinar-um-detector-da-pronúncia-moah)). [MOAH-038](#moah-038--chamada-e-pedido-na-mesma-frase) continua planejado e não é capítulo daqui. A voz atual e a Faber ([MOAH-041](#moah-041--escolher-a-voz-falada-padrão)) permanecem.
- **Base já existente, sem novo item:** registro, pendência e checkpoint da Imex na CLI (MOAH-026); fila e agenda sintética ([MOAH-034](#moah-034--rotina-local-de-tech-lead)), que não substituem o Google; laço de voz em modo teste ([MOAH-036](#moah-036--voz-ativada-pelo-nome-moah)); fala duplicada em observação ([MOAH-040](#moah-040--acompanhar-relato-de-fala-duplicada)). O início do dia completo continua em MOAH-016. O capítulo 6 avisa reuniões próximas da agenda Google da Imex, em leitura. MOAH-004 continua mudanças, conflitos e o restante dos avisos de calls.

### Capítulo 1 — Conta e agenda Imex

- **Objetivo:** a voz lê a agenda Google do domínio `imex` em um dia civil, só com os eventos devolvidos pela API.
- **Dependências:** conector publicado em `d518735` e [MOAH-042](#moah-042--contas-do-assistente-de-voz). Sem `google.calendarios.imex`, a consulta usa `primary` da conta vinculada ao domínio. `moah voz uso` permanece em `pessoal`. `moah voz uso --dominio imex` é o laço desse domínio. O texto pode ser provado com `moah voz pedido --dominio imex`.
- **Estado:** parcial. A consulta por texto e voz está coberta por `tests/agenda.test.ts` com HTTP simulado, inclusive páginas, agenda vazia, rede, autorização e Calendar API desativada. O escopo da agenda continua `calendar.events.readonly`. A comparação com a agenda Google na CLI e no JBL ainda não foi feita. Relatos: [2026-11-25-011](cursror-dev/execucoes/2026-11-25-011-agenda-google.md), [2026-11-27-001](cursror-dev/execucoes/2026-11-27-001-conta-google-imex.md) e [2026-11-27-002](cursror-dev/execucoes/2026-11-27-002-agenda-imex.md).
- **Aceite observável:** com a conta conectada e o calendário da Imex configurado, “quais são minhas reuniões hoje?” no domínio `imex` fala só horários e títulos daquele dia, ou a frase de agenda vazia. Sem conta, sem calendário do domínio e com falha de consulta, as falas continuam distintas. O relatório anota o resultado (`ok`, vazio, desconectado ou falha) e a quantidade, sem título de evento, token ou identificador de conta. A agenda sintética de [MOAH-034](#moah-034--rotina-local-de-tech-lead) permanece outra fonte.

### Capítulo 2 — Lembretes confiáveis

- **Objetivo:** criar, alterar, cancelar e repetir um lembrete local, e anunciá-lo só com `voz uso` aberto, na voz Faber já configurada.
- **Dependências:** ferramentas locais já publicadas em `540e70a` e `74a8182`, laço de [MOAH-036](#moah-036--voz-ativada-pelo-nome-moah) e síntese de [MOAH-041](#moah-041--escolher-a-voz-falada-padrão). Não depende da agenda Google. [MOAH-040](#moah-040--acompanhar-relato-de-fala-duplicada) segue observação: uma fala duplicada nova é registrada e não conta como aceite deste capítulo.
- **Estado:** implementado. O teste automático está publicado em `c411dea`. No JBL, Airton relatou em 30/11/2026 que o lembrete esperou a resposta terminar e foi anunciado. Cancelamento e retomada depois do reinício continuam sem relato manual. A fila sobrevive ao encerramento do processo. O aviso vencido durante a saudação, a captura, a transcrição, a execução ou a resposta espera o turno. `tests/voice-request.test.ts`, `tests/reminder-persist.test.ts`, `tests/reminder-turn.test.ts` e `scripts/voz/lembrete_sessao.py` cobrem o relógio e a reprodução controlados. Relatos: [008](cursror-dev/execucoes/2026-11-25-008-lembrete-voz.md), [009](cursror-dev/execucoes/2026-11-25-009-alterar-lembrete.md), [010](cursror-dev/execucoes/2026-11-25-010-lembrete-recorrente.md), [2026-11-30-001](cursror-dev/execucoes/2026-11-30-001-lembrete-persistencia.md) e [2026-11-30-002](cursror-dev/execucoes/2026-11-30-002-lembrete-turno.md). Serviço automático e novas integrações ficam fora deste capítulo.
- **Aceite observável:** com `voz uso` aberto, um lembrete vencido é anunciado e fica `entregue` só se a reprodução termina. Falha de áudio grava `erro=` e não marca entrega. Um prazo que vence durante a saudação, a captura, a transcrição, a execução ou a resposta espera o fim do turno. Alterar ou cancelar antes do aviso descarta a frase antiga. Alterar muda o mesmo job. Cancelar encerra o pendente. “A cada” avisa uma vez por ciclo e não recupera atrasos. Fechar o laço antes do prazo adia o anúncio. Criar, alterar, cancelar e a recorrência permanecem na fila depois de encerrar o processo, no mesmo domínio. Reabrir antes do prazo entrega no horário. Reabrir depois anuncia o vencido uma vez. O computador desligado não fala. O registro guarda o resultado, sem o texto do lembrete quando ele for privado.

### Capítulo 3 — Pendências e checkpoints pela voz

- **Objetivo:** a voz consulta pendências e o último checkpoint no domínio `imex`, com ou sem projeto.
- **Dependências:** CLI já validada em MOAH-026 e `tests/cli.acceptance.test.ts`. O laço diário no domínio `imex` é o capítulo 4.
- **Estado:** implementado no teste automático, aguardando o JBL. `moah voz pedido --dominio imex` fala pendências e checkpoint, com e sem registro, filtra o projeto e pede esclarecimento quando mais de um nome cabe na frase. A voz não grava. Relato: [2026-11-30-003](cursror-dev/execucoes/2026-11-30-003-pendencias-checkpoint-voz.md). Decisão: [ADR 0016](docs/arquitetura/decisoes/0016-consulta-falada-de-rotina.md).
- **Aceite observável:** `moah voz pedido --dominio imex` responde “quais são as pendências?” e “onde paramos?” com os registros daquele domínio. Com projeto, restringe ao projeto. Sem registro, a fala diz que não há pendência ou checkpoint. O teste automático usa dados sintéticos. A voz não conclui nem cria ação.

### Capítulo 4 — Operação diária

- **Objetivo:** `moah voz uso` atende a rotina da Imex com o laço, a Faber e o modo teste atuais.
- **Dependências:** capítulos 1 a 3 para os pedidos. [MOAH-036](#moah-036--voz-ativada-pelo-nome-moah) e [MOAH-041](#moah-041--escolher-a-voz-falada-padrão) permanecem. O verificador segue `validado: false`; este capítulo não promove modelo nem executa [MOAH-037](#moah-037--treinar-um-detector-da-pronúncia-moah).
- **Estado:** parcial. `moah voz uso` permanece em `pessoal`. `moah voz uso --dominio imex` encaminha o pedido para a Imex, com detector 0,5, confirmação acústica, modo teste e limiar 0,95. O JBL de 23/11 relatou o laço no caminho antigo, sem tabela de chamadas e sem os pedidos deste módulo.
- **Aceite observável:** um comando abre o laço no domínio `imex`. Depois do nome, um pedido de agenda, um de lembrete, um de pendência e um de checkpoint devolvem a fala do capítulo correspondente. O modo produção continua recusado. A Faber permanece a voz do laço; se o Piper falhar, o espeak entra e o console mostra `erro=`. Consulta repetida no mesmo turno fica registrada em [MOAH-040](#moah-040--acompanhar-relato-de-fala-duplicada).

### Capítulo 5 — Validação integrada

- **Objetivo:** uma sessão observável reúne agenda da Imex, lembrete, pendências e checkpoint, e separa o que o teste automático provou do que o JBL mostrou.
- **Dependências:** capítulos 1 a 4. Não inclui o início do dia completo de MOAH-016: urgência, inglês e especialistas continuam de fora.
- **Estado:** parcial. “Como está meu dia?” reúne a agenda de hoje, as pendências e o último checkpoint no domínio da sessão. O teste automático usa dados sintéticos e HTTP simulado. O JBL e o relatório que fecha os seis capítulos continuam em aberto. A mistura de pendência, resumo e checkpoint continua recusada. Relato: [2026-11-30-004](cursror-dev/execucoes/2026-11-30-004-resumo-rotina-imex.md). Decisão: [ADR 0017](docs/arquitetura/decisoes/0017-resumo-falado-do-dia.md).
- **Aceite observável:** um relatório em `cursror-dev/execucoes/` cita o comando, o domínio `imex` e o resultado de cada pedido (`ok`, vazio, indisponível ou falha), mais a suíte automática executada na rodada. O mesmo relatório declara o que foi ouvido no JBL. Não grava título de evento, texto de lembrete privado, token nem memória real. O módulo só fica aceito com os seis capítulos nesse relatório.

### Capítulo 6 — Agenda proativa Imex

- **Objetivo:** com `moah voz uso --dominio imex` aberto, o MOAH consulta a agenda do dia e anuncia reuniões próximas sem um pedido falado.
- **Dependências:** capítulo 1, a fila de [MOAH-034](#moah-034--rotina-local-de-tech-lead) e a coordenação de fala do capítulo 2. A voz continua a Faber de [MOAH-041](#moah-041--escolher-a-voz-falada-padrão). O domínio `pessoal` e o domínio Aluai ficam fora desta consulta. A agenda sintética permanece outra fonte. Gmail e as demais integrações de [MOAH-042](#moah-042--contas-do-assistente-de-voz) continuam de fora.
- **Estado:** implementado no teste automático, aguardando o JBL. O laço Imex consulta o dia civil no fuso configurado ao iniciar e de hora em hora. O cache diário fica em `$MOAH_DATA_DIR/agenda/`, fora do Git. Os avisos entram na fila `aviso_agenda` e usam a mesma espera de turno dos lembretes. Em 01/12/2026 o [capítulo 7](#capítulo-7--participação-e-avisos-em-segundo-plano) passou a manter também o aviso do início e o de 5 minutos. O teste usa relógio controlado e HTTP simulado. Relato: [2026-11-30-005](cursror-dev/execucoes/2026-11-30-005-agenda-proativa-imex.md). Decisão: [ADR 0018](docs/arquitetura/decisoes/0018-avisos-proativos-da-agenda.md).
- **Aceite observável:** com os avisos habilitados, uma reunião com horário recebe aviso 10 minutos e 2 minutos antes, na frase “Airton, sua reunião Daily começa daqui a 10 minutos.”, com o título devolvido pela agenda. Dia inteiro não gera esses avisos. Ocorrências recorrentes são avisadas uma a uma. Evento novo, horário alterado ou evento ausente reagenda ou cancela os avisos pendentes, sem duplicar os que já existem. Aviso já entregue não volta depois de reiniciar o processo. Se a reunião entra na consulta faltando menos de 10 minutos, sai um aviso com o tempo que ainda falta e o de 2 minutos continua quando esse prazo ainda está no futuro. Reunião já iniciada não é anunciada. A fala espera o fim da captura, da saudação e da resposta; ao liberar, o tempo é recalculado e o aviso que já não serve é descartado. Na virada do dia o cache anterior sai e o dia novo entra. Se a consulta falha, o último cache válido daquele dia permanece, o console marca `agenda=desatualizada` uma vez por episódio e a tentativa seguinte espera o intervalo curto. `agenda.avisos.habilitado` liga ou desliga os avisos. `agenda.avisos.antecedenciasMinutos` troca os prazos; a omissão é 10 e 2. Uma alteração feita entre duas consultas pode passar despercebida. Com o MOAH parado ou o computador desligado, não há fala. O relatório guarda o resultado e a quantidade, sem título real, token ou identificador de conta.

### Capítulo 7 — Participação e avisos em segundo plano

- **Data:** 01/12/2026.
- **Origem:** pedido explícito de Airton, depois de perder uma reunião da Imex.
- **Objetivo:** o MOAH avisa sozinho, pergunta se Airton vai participar, e para quando ele entra ou encerra os avisos daquela ocorrência.
- **Dependências:** capítulo 6, a conta Google já usada na leitura da agenda e o laço de voz para as respostas. A extensão do Meet é o detector local. A API do Meet não substitui esse detector para convidado.
- **Estado:** implementado no teste automático. Sem prova na agenda real, no JBL, no `notify-send` ou no Chrome. Relato: [2026-12-01-002](cursror-dev/execucoes/2026-12-01-002-avisos-reuniao.md). Decisão: [ADR 0020](docs/arquitetura/decisoes/0020-participacao-na-reuniao.md).
- **Aceite observável:** um evento com horário recebe avisos 10 e 2 minutos antes, no início e 5 minutos depois, com título e horário. O link, quando existe, vai para a notificação. “Não vou participar”, “já entrei” e “encerra os avisos” fecham só a ocorrência. “Já vou entrar” e “me lembra daqui a X minutos” adiam e não marcam entrada. A página em preparação ou a falta de sinal deixam a participação desconhecida. Reunião futura da mesma série continua. O computador desligado não fala.

## MOAH-044 — Consulta de reuniões no Yogurt

- **Data:** 01/12/2026.
- **Origem:** pedido explícito de Airton, como Tech Lead, para consultar transcrições e notas locais do Yogurt.
- **Estado:** consulta implementada no teste automático. O Yogurt não estava instalado nesta máquina em 01/12/2026. A reunião falada, a transcrição real e o JBL continuam pendentes.
- **Responsabilidade:** leitura de reuniões gravadas no computador, separada da agenda Google e da importação de arquivo.
- **Objetivo:** pedir um resumo, as decisões, as próprias ações, os responsáveis e o trecho em que um assunto apareceu, por texto ou voz, com referência à reunião e sem enviar a transcrição a um serviço externo.
- **Dependências:** CLI de pendências já existente. Não depende de OAuth. A gravação é manual no Yogurt. O laço de voz só encaminha o pedido; durante a gravação de teste ele fica fechado.
- **Aceite observável:** com uma reunião de teste no Yogurt e o acesso de leitura ligado, `moah yogurt resumo --ultima sim` e “quais tarefas ficaram comigo?” devolvem a reunião de origem. A transcrição sai na CLI ou em arquivo fora do Git. Sem resumo do Yogurt, a fala diz que ele ainda não existe. Ação sem responsável ou prazo fica `não informado`. A mesma ação não duplica pendência. Sem domínio, nada é salvo. O relatório não contém áudio nem transcrição real. Relato: [2026-12-01-001](cursror-dev/execucoes/2026-12-01-001-yogurt.md). Decisão: [ADR 0019](docs/arquitetura/decisoes/0019-consulta-yogurt.md).

## MOAH-045 — Microfone pela entrada padrão do PipeWire

- **Data:** 03/12/2026.
- **Origem:** pedido explícito de Airton.
- **Estado:** implementado na simulação. A prova no Debian com JBL e webcam não foi feita neste capítulo. Modelos e limiares não mudam.
- **Responsabilidade:** captura do laço de voz. A saída continua em `voz.saida` ou no sink padrão.
- **Comportamento:** sem `--microfone`, seguir `default.audio.source` e o `node.name`. Acompanhar troca, desconexão e reconexão. Sem entrada, esperar sem encerrar. Com `--microfone jbl` ou `camera`, não cair na outra entrada. Uma captura por vez. Ao trocar, limpar buffer e detector e descartar candidato ou pedido incompleto. A própria resposta continua com o microfone fechado.
- **Aceite observável:** `python3 scripts/voz/test_entrada_pipewire.py` cobre a simulação. No Debian, `npm run moah -- voz uso` mostra `entrada=` da padrão; a prova nomeada segue `voz hardware --habilitar sim --microfone jbl` e `--microfone camera`. Relato: [2026-12-03-003](cursror-dev/execucoes/2026-12-03-003-entrada-padrao.md). Decisão: [ADR 0022](docs/arquitetura/decisoes/0022-entrada-padrao-do-pipewire.md).

## MOAH-046 — Conversa de voz contínua

- **Data:** 04/12/2026.
- **Origem:** pedido explícito de Airton.
- **Estado:** implementado no teste automático. A prova no microfone continua em aberto. A interrupção durante a fala do MOAH não foi implementada.
- **Responsabilidade:** sessão de voz. Reusa o laço acústico e o diálogo já existente. Não é memória persistente e não cancela lembrete nem review em andamento.
- **Comportamento:** “MOAH” abre a sessão. Os turnos seguintes não repetem o nome. O contexto temporário guarda assunto, US, pergunta e ações já encaminhadas, e sai ao encerrar. Trinta segundos contínuos sem fala do usuário, só na espera, voltam à palavra de ativação sem aviso. A pausa entre palavras continua no silêncio curto. “Obrigado, era isso.” e as outras despedidas fecham com “Até depois.” Uma pergunta sobre encerrar não fecha. “Obrigado, agora revisa outra US” continua.
- **Aceite observável:** `npm test` e `python3 scripts/voz/test_sessao_conversa.py` no Python do runtime de voz. No Debian, o roteiro falado de [voz](docs/operacao/voz.md). Relato: [2026-12-04-001](cursror-dev/execucoes/2026-12-04-001-conversa-continua.md). Decisão: [ADR 0023](docs/arquitetura/decisoes/0023-conversa-de-voz-continua.md).

## MOAH-048 — Assistente geral com contextos especializados

- **Data:** 07/12/2026.
- **Origem:** pedido explícito de Airton.
- **Estado:** implementado no teste automático. Pesquisa na internet e memória de inglês não existem. Modelo real e microfone não validados.
- **Responsabilidade:** interpretação de cada turno. Imex, Aluai e inglês não limitam os assuntos.
- **Comportamento:** contextos e ferramentas vêm de catálogos. Imex, Aluai e inglês são registros iniciais. Um pedido pode recuperar memória, usar ferramenta e responder em sequência. Contexto ou ferramenta sugeridos pelo modelo não são criados. A confirmação segue a política da ferramenta.
- **Aceite observável:** `node --test dist/tests/contextual-dialogue.test.js`. Decisão operacional: [diálogo contextual](docs/operacao/dialogo-contextual.md).

## MOAH-047 — Interpretação de fala incerta

- **Data:** 07/12/2026.
- **Origem:** pedido explícito de Airton, a partir de “Moa, Fisqua de review da US32265.”.
- **Estado:** implementado no teste automático. A prova no microfone continua em aberto.
- **Responsabilidade:** interpretação da sessão de voz. O modelo propõe; a delegação de review já existente executa.
- **Comportamento:** pedido explícito segue direto. Fala provável, com palavra incerta, pergunta com a US já entendida e espera confirmação. “Sim”, “isso” e “pode fazer” confirmam. Correção de número atualiza a US. Recusa e resposta ambígua não encaminham. Mudança de assunto abandona a proposta. Sem ação sustentada, a pergunta não inventa review.
- **Aceite observável:** `npm test` cobre variações de transcrição, confirmação curta, correção, recusa, ambiguidade e mudança de assunto, com executor simulado. Relato: [2026-12-07-001](cursror-dev/execucoes/2026-12-07-001-interpretacao-da-fala.md). Decisão: [ADR 0024](docs/arquitetura/decisoes/0024-interpretacao-da-fala.md).


## Conversa de voz natural — pedido de 07/12/2026

Origem: pedido explícito de Airton nesta conversa. Responsabilidade: MOAH mantém contexto temporário e executa consultas por capacidades verificadas; desenvolvimento prepara código/testes e Airton valida no Debian. Estado: implementação do capítulo e testes automáticos, com prova no modelo e microfones reais pendente. Aceite: nome → pergunta de clima → comentário sobre corrida → continuação → despedida. [Contrato](docs/produto/conversa-voz.md), [roteiro](docs/operacao/conversa-voz-teste.md) e [evidência](cursror-dev/execucoes/2026-12-07-004-conversa-voz-contexto.md). Não declara conclusão do processo de voz completo.

## Organização arquitetural — 07/12/2026

Origem: pedido explícito de Airton para avaliar e aplicar Clean, SOLID, DDD e Hexagonal. Responsabilidade: engenharia do MOAH. Estado: capítulo de organização implementado; migração completa das dependências permanece planejada. [Issue 11](https://github.com/AirtonDomiciano/moah/issues/11), [ADR 0025](docs/arquitetura/decisoes/0025-organizacao-modular-e-dependencias.md) e [mapa com próximos recortes](docs/arquitetura/estrutura/README.md).

## Preparar o motor real da conversa — 07/12/2026

Pedido explícito: fazer funcionar a conversa e priorizar a indisponibilidade. Levantamento de Airton: runtime, pesos e configuração ausentes. Responsabilidades: instalação local no Debian; o runtime verifica o contrato antes da voz; Airton valida o áudio. Estado: Ollama 0.40.21 e `qwen3.5:9b` instalados neste Debian, diagnóstico real aprovado e conversa por texto exercitada. A prova no JBL e na câmera continua pendente. Sem nuvem, troca de driver ou retreino acústico. [Execução](cursror-dev/18-ativar-modelo-local-voz.md), [operação](docs/operacao/modelo-local-voz.md), [evidência](cursror-dev/execucoes/2026-12-07-006-modelo-local-voz.md).


## MOAH-049 — Ideias do Dot do ChatGPT aplicadas ao MOAH

- Data: 11/12/2026.
- Origem: pedido explícito de Airton para pesquisar funcionamento do Dot e registrar em branch.
- Estado: levantamento e plano documentados; implementação e validação futuras.
- Responsabilidade: evolução transversal de 05–06–09, conversa/voz e runtime, aproveitando MOAH-015, 023, 033, 043, 046–048.
- Proposta técnica: memória seletiva com fonte e validade; continuidade e isolamento; responsabilidades persistentes; delegação acompanhada; proatividade controlada e atividade consultável.
- Próximo passo: inspecionar diálogo atual e fechar um capítulo de continuidade/isolamento antes de ampliar memória ou autonomia.
- Decisões pendentes: esquema de memória, recuperação, gatilhos e limites serão refinados por etapa. Não adotar banco vetorial ou infraestrutura remota por suposição.
- Fonte e aceite: [Dot para o MOAH](docs/produto/dot-para-moah.md). Sem mudança de runtime neste registro.

## MOAH-051 — Descoberta de recursos no SSD

- Data: 15/12/2026.
- Origem: pedido explícito de Airton para catalogar o SSD e deixar de depender de caminhos absolutos.
- Estado: implementado e validado na branch `feature/agent-discovery`; seleção do workspace Cursor e autenticação da CLI continuam pendentes.
- Responsabilidade: catálogo local, sem autorização de execução. Imex, Aluai e pessoal permanecem isolados.
- Proposta técnica adotada: inode como identidade, SQLite versão 6, inventário regenerável em `moah-data` e diagnóstico separado de workspace, skill e MCP.
- Decisão pendente: qual candidato autorizar e se `review.workspace` deve ser regravado. A memória diária ainda não muda de diretório porque credenciais e voz não foram copiadas.
- Fonte: [arquitetura](docs/arquitetura/workspace-discovery.md) e [operação](docs/operacao/workspace-discovery.md).

## MOAH-050 — Continuidade do diálogo e análise assíncrona de US

Registrado em 14/12/2026 a pedido explícito de Airton. A responsabilidade pela interpretação, aprovação contextual e acompanhamento é do MOAH. A governança da análise permanece com o Cursor IMEX. A proposta técnica usa interpretação estruturada, uma fila privada e consultas de estado vinculadas à sessão.

O recorte de texto foi implementado e validado com o Qwen local e serviços simulados. Continuam pendentes a prova com microfone e o ambiente corporativo autorizado. A retenção dos relatórios e a interrupção por voz durante a síntese dependem de decisão posterior. Consulte o [diagnóstico](docs/diagnosticos/voice-ultron-estabilizacao.md) e a [execução](cursror-dev/execucoes/2026-12-14-voz-dialogo.md).


## Evolução após finalizar a voz — OpenJarvis e OpenUltron

- **Data:** 22/12/2026.
- **Origem:** pedido explícito de Airton para registrar o levantamento e retomá-lo somente depois de finalizar a voz por completo.
- **Estado:** planejado; nenhuma capacidade nova implementada ou habilitada por este registro.
- **Responsabilidade:** evolução de MOAH-006, MOAH-015, MOAH-023, MOAH-033, MOAH-039, MOAH-041, MOAH-049 e MOAH-050. MOAH interpreta, delega e acompanha; especialistas executam no próprio contexto. O Cursor IMEX mantém a governança e o acesso ao MCP corporativo.
- **Dependência de início:** fechar a estabilização da voz na `voice-ultron-for-moah`, com evidências do Qwen e microfone real: ativação, pedido completo, continuidade, lote de US sem perdas, confirmação, tratamento de falhas e encerramento sem reativação indevida. Registrar pendências reais de conectores separadamente; não declarar voz concluída apenas pela suíte sintética.
- **Decisão de Airton:** deixar esta evolução para depois da voz. A ordem abaixo e a forma de integração são propostas técnicas a revisar naquele momento.

### Componentes candidatos e forma de reaproveitamento

| Componente | Fonte examinada | Aplicação proposta |
| --- | --- | --- |
| Ciclo modelo → ferramenta → resultado → próximo passo | [OpenJarvis orchestrator.py](https://github.com/open-jarvis/OpenJarvis/blob/main/src/openjarvis/agents/orchestrator.py) | Adaptar o padrão ao núcleo TypeScript existente, com limite de etapas, proteção contra repetição e política antes da execução. |
| Agendamento e histórico persistentes | [scheduler/store.py](https://github.com/open-jarvis/OpenJarvis/blob/main/src/openjarvis/scheduler/store.py) | Adaptar tabelas e contratos ao SQLite do MOAH; acrescentar deduplicação, retomada e tratamento de execução interrompida. |
| Continuidade de agentes | [operative.py](https://github.com/open-jarvis/OpenJarvis/blob/main/src/openjarvis/agents/operative.py) | Recuperar estado e histórico entre execuções, sem depender da sessão de voz aberta. |
| Memória automática em segundo plano | [memory/service.py](https://github.com/open-jarvis/OpenJarvis/blob/main/src/openjarvis/memory/service.py) | Avaliar extração de fatos e decisões com domínio, fonte, correção e esquecimento. A fila examinada é de melhor esforço e pode descartar entradas; não usá-la como fila durável de tarefas. |
| Pesquisa em documentos | [Guia de memória](https://github.com/open-jarvis/OpenJarvis/blob/main/docs/user-guide/memory.md) | Começar avaliando SQLite/FTS5 com referências; busca semântica depende de necessidade medida. |
| Ferramentas por agente | [tool_resolver.py](https://github.com/open-jarvis/OpenJarvis/blob/main/src/openjarvis/agents/tool_resolver.py) | Adaptar catálogo de capacidades; preservar isolamento pessoal/IMEX/Aluai e autorização de cada executor. |
| Síntese local em português brasileiro | [kokoro_tts.py](https://github.com/open-jarvis/OpenJarvis/blob/main/src/openjarvis/speech/kokoro_tts.py) | Experimentar adaptador Python isolado; comparar com a saída efetiva do MOAH, qualidade, latência e consumo antes de trocar a voz. |
| Identificação de locutor | [OpenUltron voice_id.py](https://github.com/codeWithNitish01/OpenUltron/blob/main/src/ultron/voice_id.py) | Avaliar perfil opcional e calibração no ambiente real; não confundir identificação de voz com autorização de ações. |

### Limitações confirmadas no levantamento

Os arquivos [agent_tools.py do OpenJarvis](https://github.com/open-jarvis/OpenJarvis/blob/main/src/openjarvis/tools/agent_tools.py) e [do OpenUltron](https://github.com/codeWithNitish01/OpenUltron/blob/main/src/ultron/tools/agent_tools.py) não entregam, sozinhos, a delegação real desejada: `agent_spawn` cadastra metadados em dicionário, `agent_send` publica evento e pode indicar entrega mesmo após falha de publicação, e `agent_kill` altera o estado registrado sem encerrar um processo nesse método. Usar como referência de interface, não como prova de execução ou cancelamento.

A delegação do MOAH precisa vincular tarefa e executor reais, persistir identificadores e evidências, distinguir proposta/fila/envio/conclusão/falha e comprovar cancelamento. Exemplo futuro: pedir análise de duas US, encaminhar ambas ao Cursor IMEX, consultar sem duplicar, preservar falha parcial e avisar somente quando houver resultado confirmado.

### Ordem proposta e aceite futuro

1. **Delegação persistente e acompanhamento:** tarefa por alvo, executor identificado e estados verificáveis; reiniciar o MOAH e consultar sem reenviar tarefas já aceitas.
2. **Aviso de conclusão:** notificação persistida e deduplicada, inclusive após encerrar a sessão de voz; respeitar falha parcial e não prometer aviso sem mecanismo ativo.
3. **Experimento de TTS:** medir Kokoro em português brasileiro no PC de Airton, mantendo a saída atual disponível até aceite.
4. **Memória e pesquisa:** recuperar decisões/documentos com fonte, corrigir/esquecer informações e demonstrar isolamento entre domínios.
5. **Rotinas agendadas:** resumo diário e acompanhamento periódico com fontes autorizadas, fuso, pausa e histórico de execução; reaproveitar filas existentes antes de criar outra.

**Integração pendente:** preservar o núcleo Node/TypeScript e Qwen local como proposta inicial; adaptar contratos e reaproveitar componentes Python isolados quando houver benefício comprovado. Não importar os dois frameworks inteiros por padrão. Antes de incorporar código, fixar os commits das fontes, revisar testes e dependências e preservar licenças/avisos aplicáveis. Ambos os repositórios examinados apresentam Apache 2.0 ([OpenJarvis](https://github.com/open-jarvis/OpenJarvis/blob/main/LICENSE), [OpenUltron](https://github.com/codeWithNitish01/OpenUltron/blob/main/LICENSE)); modelos e dependências precisam de revisão própria. Os links acima apontam para branches móveis e devem ser reconferidos na retomada.
