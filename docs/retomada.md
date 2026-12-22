# Ponto de retomada do MOAH

## Voz — resposta direta e explicação gradual em 22/12/2026

Refinamento solicitado por Airton após a fala real de indisponibilidade: [issue 24](https://github.com/AirtonDomiciano/moah/issues/24). O Cursor indisponível recebe fala curta e mantém os detalhes técnicos verificados no terminal/contexto. A classificação distingue dúvida sem parte indicada de pedido de explicação/exemplo; o runtime preserva proposta e contexto no caminho de explicação, sem executar ferramentas. [Registro](../cursror-dev/execucoes/2026-12-22-voz-resposta-direta.md).

Node 22.24.0, provedor e serviços simulados: 8 testes novos e 140 focados passaram; typecheck, build e arquitetura passaram. Suíte completa: 341/347, com as mesmas 6 falhas da base `a92908a`. As asserções de impedimento dos testes do cenário 2 passaram a verificar detalhes no terminal; os bloqueios e efeitos continuam cobertos. Próxima prova no Qwen/JBL: capacidade → “não entendi” → ponto escolhido; API → exemplo. Qualidade da classificação real e explicação não foram medidas nesta rodada. Não conclui a voz nem os cenários pendentes de delegação.

## Voz — cenário 2 em 22/12/2026

Após Airton confirmar 12/12 testes do cenário 1 no Debian, a [issue 23](https://github.com/AirtonDomiciano/moah/issues/23) alinha disponibilidade e enfileiramento. O diálogo reusa o `preflight` antes de criar cada tarefa; um bloqueio conhecido ou uma falha do probe impede fila e worker para esse alvo, com causa observável na fala. A checagem no worker continua ativa. Fila local passa a informar que o envio ainda não foi confirmado. Não há reenvio nem notificação automática. [Operação](operacao/review-imex.md) e [evidências](../cursror-dev/execucoes/2026-12-22-voz-cenario-2.md).

Node 22.24.0, serviços simulados: 21/21 testes novos e 132/132 focados passaram, incluindo os do cenário 1; typecheck, build e 3 testes arquiteturais passaram. Suíte completa: 333/339 aprovados, com as mesmas seis falhas da base `65dcc86` (312/318). Validação de disponibilidade e fala no Debian/Qwen/JBL fica com Airton. Objetivo ambíguo, confirmação com complemento, continuidade geral e acompanhamento continuam pendentes; o processo de voz não está concluído.

## Voz — cenário 1 em 22/12/2026

A [issue 22](https://github.com/AirtonDomiciano/moah/issues/22) corrige o despacho pelo fallback após interpretação inválida na `voice-ultron-for-moah`. Falha de contrato ou inferência encerra o turno com uma pergunta de nova tentativa, sem executar nem enfileirar análise; o contexto e a proposta continuam disponíveis. Um contrato rejeitado durante a aplicação também não volta ao parser offline. Relógio e despedida continuam locais. Evidências: [execução do cenário 1](../cursror-dev/execucoes/2026-12-22-voz-cenario-1.md).

Validação com Node 22.24.0 e dependências simuladas: 111/111 testes focados; typecheck, build e 3 testes arquiteturais passaram. A suíte completa teve 312/318 aprovados, com as mesmas seis falhas presentes na base além da regressão agora corrigida. Qwen, JBL e integrações reais não foram exercitados nesta rodada. Próximo passo: Airton atualizar a branch e validar localmente; os cenários de disponibilidade, objetivo, complemento e acompanhamento permanecem pendentes. A voz completa não está concluída.

## Onde retomar em 15/12/2026

A `main` já reúne o catálogo do SSD, a observabilidade e o registro de estabilização da voz. Os números de testes abaixo correspondem a cada etapa do desenvolvimento. A validação conjunta após o rebase continua pendente.

| Frente | Próxima verificação |
| --- | --- |
| [Cursor IMEX](operacao/workspace-discovery.md) | Confirmar o workspace autorizado, a autenticação da CLI, a skill e o MCP antes de solicitar uma análise real. |
| [Voz](diagnosticos/voice-ultron-estabilizacao.md) | Repetir os cenários com o Qwen após o rebase e conferir no JBL se todos os números de US entram na confirmação. |
| [Agenda](operacao/dialogo-contextual.md) | Validar com uma conta conectada se a consulta preserva data e domínio entre turnos. |
| [Grafana](operacao/observabilidade.md) | Verificar a correlação dos eventos de uma conversa real com a telemetria habilitada. |

## Navegação

- [Arquitetura e catálogo](#arquitetura)
- [Voz e interpretação](#voz)
- [Agenda e integrações](#integracoes)
- [Observabilidade](#telemetria)
- [Rotina e ativação por voz](#ativacao)
- [Histórico Git e manutenção](#manutencao)

Os registros a seguir descrevem o ambiente e as evidências de cada capítulo. Caminhos, branches e pendências antigas podem ter mudado desde então.

<a id="arquitetura"></a>

## Arquitetura e catálogo

### Descoberta de recursos — 15/12/2026

Na branch `feature/agent-discovery`, o catálogo do SSD passa a localizar projetos, agentes, skills e workspaces sem tratar o nome da pasta como identidade. A varredura fria leu 17.117 diretórios em 37,8 s. A seguinte, já sem `.Trash-1000`, não inseriu duplicata e marcou 20 recursos indisponíveis. O workspace configurado do Cursor IMEX não existe; o diretório com `.cursor` está em `IMEX/WEB/Outros/agent-code-review/ia-work`. Há 30 candidatos, nenhum autorizado. A CLI do Cursor está instalada e não autenticada. A skill `review-us-imex` não apareceu. A cópia do SQLite em `moah-data` preservou 2 registros e a origem em casa; contas e voz não foram copiadas. `npm test`: 290 testes. Guia: [operação](operacao/workspace-discovery.md). A descoberta foi integrada à `main` após essa validação.

### Diagramas do ecossistema — 15/12/2026

[Seis diagramas de arquitetura](arquitetura/diagramas.md) distinguem componentes existentes e integrações planejadas. Mudança apenas documental.

### Organização do código — 07/12/2026

Reorganização sobre o novo commit `cae043a`: [mapa para localizar cada capacidade](arquitetura/estrutura/README.md), [ADR 0025](arquitetura/decisoes/0025-organizacao-modular-e-dependencias.md) e [evidências](../cursror-dev/execucoes/2026-12-07-005-arquitetura-modular.md). `application` agora agrupa conversa, voz, memória, ações, agenda, execução e avaliação. Adaptadores de armazenamento e áudio têm diretórios próprios; a montagem do provedor de voz fica em `bootstrap`. Comandos de uso não mudaram. `npm test` inclui controle de imports; 55 dependências legadas continuam explícitas. Typecheck passou; os 174 testes comportamentais tiveram o mesmo resultado da base neste ambiente: 167 passaram e 7 falharam. Os 3 novos testes arquiteturais passaram. Não houve validação de hardware. Próximo recorte: porta de memória para separar `work-log.ts` de SQLite, conforme o mapa.

### Dot para o MOAH — 11/12/2026

Registrado por pedido de Airton em branch própria: [levantamento e plano](produto/dot-para-moah.md), MOAH-049. Pesquisa oficial separada de propostas técnicas e detalhes internos não confirmados. Entrega documental; não implementa memória, proatividade ou novos executores. Reusa contratos existentes. Próximo capítulo sugerido: inspecionar continuidade/isolamento do diálogo e validar correções e respostas curtas antes de ampliar escopo.

<a id="voz"></a>

## Voz e interpretação

### Diálogo por voz — 14/12/2026

Na branch `voice-ultron-for-moah`, o capítulo MOAH-050 consolidou interpretação, estado de sessão e delegação para o Cursor IMEX. O Qwen local passou em 68/68 cenários e numa conversa de oito turnos com agenda e executor simulados. A suíte local passou em 279 testes de comportamento e 3 de arquitetura. O diagnóstico do modelo retornou pronto. A CLI do Cursor existe, mas o workspace configurado está ausente e a integração corporativa não foi validada. A prova com microfone permanece pendente.

Leia o [diagnóstico](diagnosticos/voice-ultron-estabilizacao.md), as [medições](diagnosticos/voice-ultron-qwen.json) e o [registro de execução](../cursror-dev/execucoes/2026-12-14-voz-dialogo.md). Para repetir a validação sintética, execute `npm run build` e `npm run validar-dialogo`.

### Motor local e conversa por texto — 07/12/2026

Sobre `e1ef329`, o patch do modelo local foi aplicado e `bash scripts/llm/preparar-local.sh` rodou neste Debian. Ollama 0.40.21, serviço de usuário em loopback, `qwen3.5:9b` na RTX 5070 com contexto 4096 e processador 100% GPU. O config privado ganhou `llm` depois do diagnóstico real, com backup e modo 0600; Google, review, fuso e voz foram mantidos. A conversa por texto veio do modelo, pediu o que organizar, respondeu Curitiba e encerrou em “Beleza MOAH, obrigado!”. O microfone não foi exercitado. Próximo passo de Airton: `npm run moah -- voz uso`. [Preparação](operacao/modelo-local-voz.md), [roteiro](../cursror-dev/18-ativar-modelo-local-voz.md) e [relatório](../cursror-dev/execucoes/2026-12-07-006-modelo-local-voz.md).

### Conversa natural e clima — 07/12/2026

Sobre `223fe5d`, implementado capítulo de organização do contexto, tom de conversa, limpeza da sessão encerrada e previsão real de hoje/amanhã pela Open-Meteo. Sem cidade, pergunta; `MOAH_WEATHER_CITY` é opcional. Histórico corporativo não é enviado ao serviço de clima. A evidência vale por 15 minutos. Conversa sobre corrida usa a previsão recente no contexto do modelo. Não há prova no Debian/JBL nem restauração comprovada do servidor LLM. O novo trabalho foi preparado em checkout separado e não publicado no remoto. Contrato: [produto](produto/conversa-voz.md). Execução e limites: [relatório](../cursror-dev/execucoes/2026-12-07-004-conversa-voz-contexto.md). Próximo passo: aplicar a entrega sobre a versão em uso e validar modelo por texto, depois a conversa no microfone seguindo [roteiro](operacao/conversa-voz-teste.md).

### Provedor e ciclo de voz — 07/12/2026

Antes da instalação, `moah voz uso` falou “O modelo de linguagem está indisponível.” e voltou a `ouvindo` no mesmo turno. A causa era configuração: o config privado não tinha `llm`, não havia `MOAH_LLM_*`, e o simulador padrão virava provedor ausente. Não houve chamada HTTP.

O motor local foi instalado e validado por texto nesta máquina. Ollama 0.40.21 está no usuário, a unidade `moah-llm.service` escuta só em `127.0.0.1:11434`, os pesos de `qwen3.5:9b` estão em `/media/projetos/models/ollama` e o config privado aponta para esse endpoint. `voz diagnostico` respondeu `pronto=true`. A prova no microfone continua com Airton. Detalhe: [2026-12-07-006](../cursror-dev/execucoes/2026-12-07-006-modelo-local-voz.md).

`voz uso` confere o modelo antes de abrir o microfone. Se a inferência falhar no meio da conversa, a sessão permanece aberta e a fala explica a falha; o pedido seguinte tenta de novo. “Beleza MOAH, obrigado!” encerra no código, com “Até depois.”, porque o qwen3.5 manteve a sessão aberta nessa frase. Relógio e os outros comandos determinísticos continuam com a sessão aberta.

`verificador=teste` não é só registro. Com fala no clipe, o modo libera a decisão (`permitir=True`) e o score ainda precisa passar do limiar 0,95; abaixo disso não há saudação. O modo não grava `validado`. O manifesto local segue `validado: false`, `limiarOperacional: null`, `limiarCalibrado: 0.8`. Produção, com esse manifesto, rejeita por `modelo_nao_validado` e não saúda:

```bash
npm run moah -- voz escutar --habilitar sim --microfone jbl --confirmar-ativacao acustico --modo-verificador producao --diagnostico sim
```

O laço diário continua:

```bash
npm run moah -- voz uso
```

Para o modelo responder conversa geral, o servidor compatível precisa estar no ar e a configuração precisa apontar para ele, como em [conversa](operacao/conversa.md). `npm run validar-llm` é a avaliação desse endpoint, separada do microfone.

### Assistente geral — 07/12/2026

Contextos são um catálogo extensível. Imex, Aluai e inglês são os registros iniciais. Um quarto contexto sintético entra sem mudar o prompt central. Pesquisa na internet não existe. Ver [diálogo](operacao/dialogo-contextual.md). Modelo real e microfone não validados.

### Diálogo geral — 07/12/2026

Camada contextual sobre da5f187; ver [operação](operacao/dialogo-contextual.md). Modelo/GPU e headset real não validados.

Atualizado em 07/12/2026, horário de São Paulo.

### Fala incerta — 07/12/2026

Pedido explícito de review segue direto para a delegação já existente. “Moa, Fisqua de review da US32265.” não executa: o MOAH pergunta “Airton, você quer que eu faça o code review da US 32265?”. “Isso.”, “sim” e “pode fazer” confirmam. “Não, é a 32266.” troca o número e encaminha. “Não” não chama o executor. “Talvez” pergunta de novo. “Que horas são?” deixa a proposta e responde o relógio. A proposta fica na sessão. O modelo devolve JSON; o código confere intenção e US. Prova automática: [2026-12-07-001](../cursror-dev/execucoes/2026-12-07-001-interpretacao-da-fala.md). Decisão: [ADR 0024](arquitetura/decisoes/0024-interpretacao-da-fala.md). O microfone ainda não foi exercitado.

### Conversa contínua — 04/12/2026

`moah voz uso` abre uma sessão no nome MOAH e segue os turnos seguintes sem repetir o nome. Cerca de 30 s sem fala do usuário, só na espera, voltam ao nome sem aviso. A despedida fala “Até depois.”. O contexto temporário sai com a sessão; lembrete e review já encaminhados ficam. A interrupção durante o TTS não está implementada. Prova automática: [2026-12-04-001](../cursror-dev/execucoes/2026-12-04-001-conversa-continua.md). Decisão: [ADR 0023](arquitetura/decisoes/0023-conversa-de-voz-continua.md). O microfone ainda não foi exercitado neste capítulo.

<a id="integracoes"></a>

## Agenda e integrações

### Consulta de agenda entre turnos — 11/12/2026

Não há issue do GitHub para este recorte. As issues abertas [#2](https://github.com/AirtonDomiciano/moah/issues/2) e [#3](https://github.com/AirtonDomiciano/moah/issues/3) continuam a visão geral e o agente de reuniões; não descrevem este capítulo. A lista pública em 11/12/2026 também não tem outro item deste recorte.

Na sessão com modelo, “Tenho alguma reunião hoje?” guarda a consulta e resolve “hoje” pelo relógio e pelo fuso. Se a fala não diz o domínio, a resposta pede só o domínio, mesmo que o modelo devolva o domínio da sessão dentro de um objeto. “Hoje, 10 de dezembro” não repete a pergunta da data. Uma resposta curta cuja interpretação traz o domínio da sessão, como o objeto `{dominio, filtro}`, completa o pedido e consulta. Outro domínio é recusado pela política e a sessão não muda. “Amanhã” troca a data já guardada; um `filtro` do modelo não a desfaz. “Seria apenas essa?” consulta de novo e fala os eventos devolvidos. Texto do modelo que afirma reunião ou horário não é falado; se vier junto de uma despedida, a sessão encerra sem esse texto. O diagnóstico marca `consultaAgenda`, `resultadoAgenda` e `quantidade`, sem título, link ou token. Prova automática: [2026-12-11-001](../cursror-dev/execucoes/2026-12-11-001-agenda-parametros.md). O recorte de [10/12](../cursror-dev/execucoes/2026-12-10-001-agenda-continua.md) cobria a fala, não o `valor` em objeto. Não houve consulta à agenda real nem prova no JBL.

### Code review IMEX — 03/12/2026

A CLI delega análise ao `cursor agent` em modo `ask`. O contrato não fixa voto nem uma norma. A voz continua de fora. O teste automático usa executor simulado e não declara a integração completa. No Debian, a conferência real viu o comando, a falta de login da CLI, `devops-imex` na lista e a skill `review-us-imex` fora das pastas que essa CLI carrega. O servidor de arquitetura não apareceu nessa lista. Nenhum prompt de review foi enviado e nada foi escrito no Azure. Guia: [review IMEX](operacao/review-imex.md). Relatos: [2026-12-03-001](../cursror-dev/execucoes/2026-12-03-001-review-us-imex-leitura.md) e [2026-12-03-002](../cursror-dev/execucoes/2026-12-03-002-review-delegacao.md). Decisão: [ADR 0021](arquitetura/decisoes/0021-delegacao-de-review-imex.md).

### Consulta ao Yogurt

Implementada em 01/12/2026, à parte do módulo de rotina. A CLI e a voz leem reuniões, notas e transcrição pelo soquete local do Yogurt. O resumo usado é o que o Yogurt já escreveu. A extração de decisão e ação é local e não chama modelo remoto. A pendência só entra com domínio explícito. A gravação continua manual. O teste automático está em `tests/yogurt.test.ts` e no relato [2026-12-01-001](../cursror-dev/execucoes/2026-12-01-001-yogurt.md). Nesta data o aplicativo não estava instalado, então não há reunião real nem medida no JBL. Guia: [yogurt](operacao/yogurt.md).

### Avisos de reunião — 01/12/2026

O capítulo 6 avisava 10 e 2 minutos só com o laço aberto e descartava a reunião depois do início. O pedido de 01/12 pede aviso espontâneo, pergunta no começo, pergunta aos 5 minutos, repetição configurável e encerramento quando Airton entra ou diz que não vai. Isso está no teste automático, sem commit. A fala no JBL, o `notify-send` nesta sessão e a extensão no Chrome não foram exercitados. Próximo passo: criar um evento de teste na agenda Imex para daqui a alguns minutos e seguir o roteiro de [2026-12-01-002](../cursror-dev/execucoes/2026-12-01-002-avisos-reuniao.md).

<a id="telemetria"></a>

## Observabilidade

### Observabilidade local — 12/12/2026

Não há issue deste recorte. A branch `feature/observabilidade-grafana` partiu de `913a947` e foi integrada à `main`. Grafana 13.4.0, Loki 3.7.11, Tempo 3.1.2, Prometheus v3.17.0 e Alloy v1.22.1 sobem só em `127.0.0.1`. A telemetria fica desligada até `MOAH_OBSERVABILITY_ENABLED=true`. O contrato da CLI e o stderr `evento=dialogo` não mudaram. O motor de diálogo não foi alterado para corrigir comportamento.

`npm test` passou com 198 testes. A sonda sintética chegou ao Loki, ao Prometheus e ao Tempo. O P95 do histograma nativo, com duas amostras de 1 ms, foi 0,001 s. O turno “Que horas são?” falou a mesma frase com a telemetria desligada e ligada; o flush de 20 eventos levou 60,75 ms. Node Exporter leu a memória do host e foi parado. O Docker não tem runtime NVIDIA, então GPU, VRAM e temperatura não têm série. Prova: [2026-12-12-001](../cursror-dev/execucoes/2026-12-12-001-observabilidade-grafana.md). Operação: [observabilidade](operacao/observabilidade.md). Não houve microfone nem chamada ao Ollama.

<a id="ativacao"></a>

## Rotina e ativação por voz

### Leia primeiro

1. A classificação do primeiro módulo, nesta página.
2. [Consulta ao Yogurt](operacao/yogurt.md), se o assunto for reunião gravada. O aplicativo ainda não foi instalado nesta máquina em 01/12/2026.
3. [Voz em operação](operacao/voz.md), para o laço e os limites do verificador.
4. Evidências acústicas, históricas quanto ao estado do Git: [2026-11-25-003 candidato 05](../cursror-dev/execucoes/2026-11-25-003-candidato-05.md), [2026-11-25-002 sessão 05](../cursror-dev/execucoes/2026-11-25-002-sessao-05.md), [2026-11-25-001 calibração](../cursror-dev/execucoes/2026-11-25-001-verificador-calibracao.md).
5. Dados e ONNX ficam em `~/.local/share/moah/voz` (fora do Git): `correcao/verificador.json`, `correcao/diagnostico-verificador-sessao03.json`.

### Primeiro módulo — rotina com voz

Escopo deste levantamento: assistente de rotina da Imex com voz, agenda Google, lembretes, pendências e checkpoints. O laço `moah voz uso` continua no domínio `pessoal`. `moah voz uso --dominio imex` abre o mesmo laço na conta da Imex. A CLI aceita `imex` em registro, pendência, checkpoint e `moah voz pedido --dominio imex`. Sem `google.calendarios.imex`, a consulta usa `primary` da conta vinculada a esse domínio.

Teste automático e relato no JBL são evidências diferentes. O JBL de 09/11/2026 é o caminho antigo de confirmação por STT. O JBL de 23/11/2026 é o relato do laço acústico em modo teste. Nenhum dos dois fecha horas, lembrete, agenda, pendência ou checkpoint falados.

| Capacidade | Classe | Teste automático | Relato no JBL |
| --- | --- | --- | --- |
| Registro manual, pendências e checkpoint na CLI, com isolamento Imex | implementada e validada | `tests/cli.acceptance.test.ts`, `tests/conversation.test.ts` (consulta de texto no simulador) | não há |
| Checkpoint falado (“Onde paramos?”) | implementada, aguardando validação real | `tests/voice-request.test.ts`: domínio `pessoal` no Ledger sintético e domínio `imex` com projeto, vazio e nome ambíguo. [2026-11-30-003](../cursror-dev/execucoes/2026-11-30-003-pendencias-checkpoint-voz.md) | não há |
| Pendências faladas | implementada, aguardando validação real | `tests/voice-request.test.ts`: lista, vazio, projeto e nome ambíguo no domínio `imex`, sem gravar. [2026-11-30-003](../cursror-dev/execucoes/2026-11-30-003-pendencias-checkpoint-voz.md) | não há |
| Lembrete local: criar, alterar, cancelar, recorrência, retomada na fila, espera do turno e entrega só se a fala terminar | implementada, aguardando validação real | `tests/voice-request.test.ts`, `tests/reminder-persist.test.ts`, `tests/reminder-turn.test.ts` e `scripts/voz/lembrete_sessao.py`. Relatos [008](../cursror-dev/execucoes/2026-11-25-008-lembrete-voz.md), [009](../cursror-dev/execucoes/2026-11-25-009-alterar-lembrete.md), [010](../cursror-dev/execucoes/2026-11-25-010-lembrete-recorrente.md), [2026-11-30-001](../cursror-dev/execucoes/2026-11-30-001-lembrete-persistencia.md) e [2026-11-30-002](../cursror-dev/execucoes/2026-11-30-002-lembrete-turno.md) | espera da resposta anunciada, relato de Airton em 30/11/2026. Cancelamento e retomada sem relato |
| Agenda Google só leitura por voz | implementada, aguardando validação real | `tests/agenda.test.ts` com HTTP simulado: hoje, amanhã, horário, dia inteiro, páginas, vazio, rede, autorização e API desativada. A consulta real e o JBL continuam em aberto. [2026-11-27-002](../cursror-dev/execucoes/2026-11-27-002-agenda-imex.md) | não há |
| Laço falado `moah voz uso` (nome, pedido, resposta) | parcial | turno, buffer, cauda e presença em `scripts/voz/test_*.py` e testes Node de voz. Isso não promove o ONNX | 23/11, modo teste: Airton relatou que o laço funcionou. Uma fala duplicada ficou em [MOAH-040](../ideias.md). Sem tabela de chamadas |
| Rotina Imex falada (agenda, pendências e checkpoint no mesmo domínio) | parcial | `moah voz uso --dominio imex` encaminha o pedido a esse domínio. Pendência e checkpoint têm teste automático em `moah voz pedido --dominio imex`. O relato no JBL continua em aberto. A pergunta que mistura pendência, resumo e checkpoint continua recusada | não há |
| Início do dia que junta agenda, pendências e checkpoint | implementada, aguardando validação real | `tests/day-routine.test.ts`: “como está meu dia?” no domínio `imex` lê agenda de hoje, pendências e último checkpoint, nomeia o projeto e separa vazio de falha. [2026-11-30-004](../cursror-dev/execucoes/2026-11-30-004-resumo-rotina-imex.md) | não há |
| Avisos proativos da agenda Imex | implementada, aguardando validação real | `tests/agenda-notices.test.ts`: início, hora cheia, evento novo, horário alterado, cancelamento, recorrência, reinício, virada do dia, falha de rede e descoberta tardia, com relógio e HTTP simulados. [2026-11-30-005](../cursror-dev/execucoes/2026-11-30-005-agenda-proativa-imex.md) | não há |
| Avisos de reunião com participação e voz | implementada no teste automático; agenda real, JBL, notify-send e extensão do Meet sem prova | `tests/meeting-notices.test.ts` e `tests/agenda-notices.test.ts`. Relato [2026-12-01-002](../cursror-dev/execucoes/2026-12-01-002-avisos-reuniao.md) | não há |

A agenda sintética (`moah agenda`, ADR 0011) é outra fonte. Ela tem teste em `tests/rotina.test.ts` e não lê o Google.

Os relatos [004](../cursror-dev/execucoes/2026-11-25-004-uso-diario.md) a [011](../cursror-dev/execucoes/2026-11-25-011-agenda-google.md) dizem “commit pendente”. Esse texto é o estado da hora em que foram escritos. O código que descrevem está publicado em `540e70a`, `74a8182` e `d518735`.

Os capítulos, as dependências e o aceite observável estão em [MOAH-043](../ideias.md#moah-043--assistente-de-rotina-imex). As lacunas abaixo foram a base desse registro.

#### Lacunas para fechar o módulo

1. Abrir o laço no domínio `imex`, com calendário desse domínio na configuração, e registrar uma consulta falada de agenda, pendência e checkpoint sem imprimir o conteúdo privado.
2. Completar o uso real da agenda: escolher a conta Imex no navegador com `moah conta google conectar --dominio imex` e repetir hoje e amanhã na CLI e no JBL. Em 27/11 a CLI respondeu conta desconectada, sem chamar a API. O token antigo em `contas/google.json` permanece sem vínculo. Relatos: [2026-11-27-001](../cursror-dev/execucoes/2026-11-27-001-conta-google-imex.md) e [2026-11-27-002](../cursror-dev/execucoes/2026-11-27-002-agenda-imex.md).
3. Anunciar no JBL um lembrete vencido, uma alteração, um cancelamento e um ciclo “a cada”, com `voz uso` aberto, e guardar só o resultado (`entregue` ou `erro=`), sem o texto do lembrete se ele for privado.
4. Ouvir no JBL a consulta de pendência e de checkpoint no domínio `imex`. O teste automático dessa frase e de `voz pedido --dominio imex` está em [2026-11-30-003](../cursror-dev/execucoes/2026-11-30-003-pendencias-checkpoint-voz.md).
5. Ouvir no JBL “como está meu dia?” no domínio `imex`. O teste automático está em [2026-11-30-004](../cursror-dev/execucoes/2026-11-30-004-resumo-rotina-imex.md). A mistura de pendência, resumo e checkpoint continua recusada.
6. Ouvir no JBL o aviso proativo de uma reunião da Imex, com o laço aberto. O teste automático está em [2026-11-30-005](../cursror-dev/execucoes/2026-11-30-005-agenda-proativa-imex.md).
7. Ouvir no Debian o aviso em segundo plano de um evento de teste, responder por voz e, se a extensão estiver carregada, entrar na chamada. O teste automático está em [2026-12-01-002](../cursror-dev/execucoes/2026-12-01-002-avisos-reuniao.md). A conta Google da Imex e a extensão do Meet continuam passos externos.
8. Fechar o aceite acústico à parte: `validado` segue `false`, o modo produção recusa a confirmação acústica, e MOAH-040 continua observação. O módulo de rotina pode ser usado em modo teste enquanto isso, e o modo teste não é aceite do verificador.

### Estado atual (código)

- CLI de memória e checkpoint na CLI estão cobertos por teste automático, inclusive no domínio `imex`. `moah voz pedido` cobre relógio, lembretes, pendências e checkpoint em teste automático. Pendência e checkpoint também no domínio `imex`, com projeto, vazio e nome ambíguo. O headset desses pedidos continua em aberto, salvo o relato do lembrete que esperou a resposta.
- **Pipeline acústico em dois estágios** em `scripts/voz/escutar.py`: detector `moah-experimental.onnx` → buffer → presença de fala no clipe → verificador MLP 16×96 (`moah-verificador.onnx`, cópia de `moah-candidato-fundo.onnx`) → saudação → pedido.
- Sem fala no clipe de confirmação o motivo é `sem_fala` e não há saudação (`manual`, `teste` e `producao`). Com fala, os três modos seguem como antes. A transcrição não decide o aceite acústico. O verificador continua `validado: false`.
- **Turno do pedido:** a cauda anterior à saudação continua no áudio, mas o pico não arma o silêncio. Só a presença de fala inicia essa contagem. Sem fala a linha é `presenca=sem_fala` e não há STT nem consulta. Evidência automática: [2026-11-23-004](../cursror-dev/execucoes/2026-11-23-004-turno-pedido.md).
- **JBL, 23/11, modo teste:** Airton relatou que o laço funcionou depois desses ajustes. Comando abaixo. Uma fala duplicada ficou em aberto como MOAH-040; não foi investigada nem corrigida. Isso não valida o verificador nem a tabela de chamadas.
- **STT legado** só com `--confirmar-ativacao stt` (confirmação por texto no trecho curto). `--confirmar-ativacao sim` usa acústico se `validado: true`, senão STT.
- **`--arranque 1.7` não resolve falsos do detector** (score ~0,99 no 1º s quieto); a escuta zera o fluxo openWakeWord a cada volta.

### O que já foi comprovado — capítulo acústico

Esta tabela é a evidência histórica da ativação. Ela não classifica agenda, lembrete, pendência nem checkpoint. Essa classificação está na seção do primeiro módulo.

| Camada | O quê | Evidência |
| --- | --- | --- |
| Sem microfone | `moah voz pedido --texto "Que horas são?"` | `npm test` / uso local |
| Headset (STT) | “moa/moá” + pedido após confirmação **STT** | JBL 09/11/2026, três ciclos; [retomada antiga] confirmação `Moa` |
| Automatizado | Turno, buffer, cauda, presença de fala | `scripts/voz/test_*`; não promove o ONNX |
| Offline ONNX | Verificador na sessão 03 | 6/8 ≥0,95, 7/8 ≥0,80; sem 8/8 |
| Headset, modo teste | Laço presença + pedido, relato de Airton em 23/11 | Uma fala duplicada (MOAH-040). Sem tabela de chamadas e sem `validado` |

**Ainda aberto:** 8/8 na sessão 03, `limiarOperacional`, modo produção, sessão 04 e os negativos `prova-*`. MOAH-040 só se a duplicação voltar.

### Falsas ativações (estágio 1)

- Microfone quieto: pico ~**0,994** no 1º s; cai a ~0,01 no seguinte (22/11).
- Após saudação/resposta do MOAH o detector ainda pontua alto sem chamada real.
- Aceite do nome falado continua **pendente** (vinte chamadas no headset sem tabela fechada).

### Verificador (estágio 2)

- Manifesto: `validado: false`, **`limiarOperacional: null`** (não usar 0,95 em produção).
- Primeira calibração registrou **`acertosSessao03: 0`** no sentido “nenhum limiar com 8/8” — **não** “score zero em todas as tomadas”.
- Reavaliação offline (25/11, mesmo SHA `749fb6fa…`): tomadas 01–06 ~0,999; **tomada-07** 0,806 na janela que cobre a fala; **tomada-08** 0,120 numa janela que não cobre a fala (janelas que cobrem ficam ≤0,049). Features do fluxo de treino e de inferência coincidem. O slot fixo [1 s, 3 s] não é o caminho usado na calibração. Melhor parcial `limiarCalibrado: 0,8` com 7/8 e 22/65 falsos. Em 0,95: 6/8 e 13/65 (parecidas 4/28, música 6/8, ambiente 3/8; saudação e conversa 0). Detalhe: [2026-11-25-001](../cursror-dev/execucoes/2026-11-25-001-verificador-calibracao.md).
- Candidato `moah-candidato-05.onnx` (SHA `168b9fc27a4bf565`), treinado em 25/11 com sessões **01, 02 e 05** e os negativos `neg-boa`, `neg-sala`, `neg-musica`. Não foi copiado para `moah-verificador.onnx` (`749fb6fa…`) nem para `moah-experimental.onnx` (`04fcd7bb…`). `validado` segue `false`.

### Próximo capítulo — ativação

As lacunas do primeiro módulo estão na seção acima. Este capítulo continua o trabalho acústico. Calibração e treino ficam pausados. O candidato 05 não entra no verificador em uso e `validado` continua `false`. Desde 03/12/2026 o uso diário segue a entrada padrão do PipeWire. `--microfone jbl` e `--microfone camera` continuam explícitos e não caem na outra entrada. A simulação está em `scripts/voz/test_entrada_pipewire.py`. A prova no Debian com JBL e webcam continua em aberto. Relato: [2026-12-03-003](../cursror-dev/execucoes/2026-12-03-003-entrada-padrao.md). O laço diário, sem repetir as flags:

```bash
npm run moah -- voz uso
```

Isso fixa detector 0,5, confirmação acústica, modo teste e limiar 0,95, com console `estado=`, `pedido=`, `resultado=` e `erro=`. O comando longo com `--diagnostico sim` continua disponível para medir o detector. Detalhe: [2026-11-25-004](../cursror-dev/execucoes/2026-11-25-004-uso-diario.md).

A fala do laço é a Piper Faber, gravada em `~/.config/moah/config.json` (`voz.sintese`). Se o Piper falhar, o laço usa espeak e imprime `erro=`. O lembrete local vencido é anunciado só com `voz uso` aberto no domínio do lembrete, na espera da ativação, fora da saudação, da captura, da transcrição, da execução e da resposta. Antes de falar, a fila é lida de novo: alteração ou cancelamento descarta o aviso antigo. Ele permanece na fila depois que o processo encerra. Lembrete “a cada” repete no mesmo job enquanto esse laço está aberto e não recupera ciclos perdidos. A consulta de voz da agenda Google é só leitura, com OAuth local. Gmail, Discord, WhatsApp e envio de mensagens continuam nas próximas etapas ([MOAH-042](../ideias.md)). Detalhe: [2026-11-25-011](../cursror-dev/execucoes/2026-11-25-011-agenda-google.md).

O candidato 05, no verificador isolado, marca 8/8 na sessão 03 em 0,80 e em 0,95 (tomada 08 sobe de 0,120 para 0,9999). No pipeline completo o detector experimental não dispara na tomada 08, então a confirmação fica 7/8. Nos negativos de ajuste, em 0,95, as parecidas sobem de 4/28 para 9/28 no modelo isolado e de 3/28 para 6/28 no pipeline. Saudação e conversa continuam em 0. Música isolada passa de 6/8 para 7/8; no pipeline cai de 2/8 para 0/8. Ambiente isolado passa de 3/8 para 2/8; no pipeline permanece 1/8. Detalhe: [2026-11-25-003](../cursror-dev/execucoes/2026-11-25-003-candidato-05.md). O aumento de parecidas impede o aceite do limiar. A sessão 04 e os `prova-*` continuam fora.

O aviso de reunião da Imex fica na fila `jobs`, no tipo `aviso_agenda`. O laço `moah voz uso --dominio imex` continua falando esses avisos quando o acompanhamento em segundo plano não está de pé. `moah reuniao acompanhar` consulta a agenda, fala pela saída padrão do PipeWire e pede `notify-send`, sem esperar o nome MOAH. Antes de falar, a ocorrência é relida: horário mudado, cancelamento, convite recusado, adiamento ou encerramento descartam o aviso. Entrega da fala não é confirmação do aviso nem participação. “Já vou entrar” adia; “já entrei” e a chamada detectada encerram só aquela ocorrência. A API do Meet não cobre quem é só convidado; a extensão local é o caminho, e ainda não foi carregada neste Debian. Prova automática: [2026-11-30-005](../cursror-dev/execucoes/2026-11-30-005-agenda-proativa-imex.md) e [2026-12-01-002](../cursror-dev/execucoes/2026-12-01-002-avisos-reuniao.md). O JBL e a agenda real continuam em aberto. Guia: [avisos de reunião](operacao/avisos-reuniao.md).

O lembrete local fica na fila `jobs` e sobrevive ao encerramento do processo, no domínio em que foi criado. A fala só sai com `voz uso` aberto nesse domínio, depois que o turno termina, na voz Faber já configurada. Com o computador desligado não há aviso. Se o prazo passou com o processo parado, a reabertura anuncia esse vencido uma vez; a recorrência não repete os ciclos perdidos e o próximo disparo conta a partir da retomada. Prova automática da fila: [2026-11-30-001](../cursror-dev/execucoes/2026-11-30-001-lembrete-persistencia.md), commit `624b5e1`. Prova automática do turno: [2026-11-30-002](../cursror-dev/execucoes/2026-11-30-002-lembrete-turno.md), commit `c411dea`. Em 30/11/2026 Airton relatou que, no JBL, o lembrete esperou a resposta terminar e foi anunciado corretamente. Cancelamento e retomada depois do reinício continuam sem relato manual.

<a id="manutencao"></a>

## Histórico Git e manutenção

### Git

- Em 30/11/2026 a retomada dos lembretes está em `624b5e1` (`fix(lembretes): garante persistencia e retomada apos reinicio`), sobre `5ae429a`. A coordenação com o turno está em `c411dea`. A consulta falada de pendências e checkpoint está em `4c4c5ab`. O resumo “como está meu dia?” está em `ea4ae56`. Os avisos proativos da agenda Imex estão na árvore local, depois desse commit, ainda sem commit próprio. A nota de 27/11 que fixava `origin/main` em `d518735` é o estado daquela hora. A nota de 25/11 que fixava `5901269` também é histórica.
- [MOAH-038](../ideias.md#moah-038--chamada-e-pedido-na-mesma-frase) e [MOAH-039](../ideias.md#moah-039--manter-a-voz-de-quem-iniciou-o-pedido) continuam planejados. [MOAH-040](../ideias.md#moah-040--acompanhar-relato-de-fala-duplicada) continua observação.
- `validado` permanece `false`. O modo produção recusa confirmação acústica sem `validado: true` e `limiarOperacional`. O modo teste não grava o manifesto.
- Áudio, ONNX, credenciais e memória real ficam fora do Git.

### Manutenção

Ao fechar um capítulo, atualize a seção correspondente e vincule o relatório em `cursror-dev/execucoes/`. Registre a data e diferencie testes simulados de validações reais. Preserve os resultados anteriores como histórico. Não versione áudio, pesos nem credenciais.
