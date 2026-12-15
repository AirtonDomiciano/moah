# Observabilidade local

A telemetria é opcional. Com `MOAH_OBSERVABILITY_ENABLED` ausente ou diferente de `true`, a CLI e a voz seguem o caminho anterior: não carregam OpenTelemetry, não abrem rede e não alteram a fala. O Grafana não participa da decisão do assistente.

## Arquitetura

O domínio em `src/domain/observability.ts` define o evento permitido e os identificadores do turno. A aplicação só chama esse contrato. A exportação OTLP fica em `src/infrastructure/observability/` e é ligada em `src/bootstrap/observability.ts` quando a CLI sobe com a variável ativa. O processo curto guarda os eventos em memória e, no `finally` de `src/cli/run.ts`, faz `forceFlush` e `shutdown` com limite de 250 ms (`MOAH_OTEL_FLUSH_MS`, entre 50 e 1000). Se o coletor não responde, o limite encerra a espera e o processo termina.

A voz Python usa `scripts/voz/observabilidade.py`, sem pacote novo. Uma thread daemon envia OTLP/HTTP JSON com timeout de 0,2 s. A fila tem 200 itens; o excedente é descartado. O áudio não espera essa rede. Com a telemetria desligada, o módulo não altera o ambiente do processo filho.

Os identificadores `sessionId`, `turnId`, `traceId`, `spanId` e `executionId` viajam no corpo do log, nos atributos do span e, quando a voz Python abre o turno, nas variáveis `MOAH_SESSION_ID`, `MOAH_TURN_ID`, `MOAH_TRACE_ID` e `MOAH_PARENT_SPAN_ID`. Eles não são label de métrica nem label indexada do Loki. O Loki indexa `service_name`, `component` e `level`.

O processo Node exporta métricas em temporality delta. O Alloy converte para cumulativo (`otelcol.processor.deltatocumulative`) e grava no Prometheus por remote write 2, com histograma nativo. Um endpoint `/metrics` num processo que já saiu não seria raspado a tempo; por isso a entrega acontece antes do encerramento.

## Dependências e versões

Imagens fixas, sem `latest`:

| Serviço | Imagem | Porta em 127.0.0.1 |
| --- | --- | --- |
| Grafana | `grafana/grafana:13.4.0` | 3001 → 3000 |
| Loki | `grafana/loki:3.7.11` | 3100 |
| Tempo | `grafana/tempo:3.1.2` | 3200 |
| Prometheus | `prom/prometheus:v3.17.0` | 9090 |
| Alloy | `grafana/alloy:v1.22.1` | 4317, 4318 e 12345 |
| Node Exporter | `prom/node-exporter:v1.13.1` | 9100, perfil `hardware` |
| DCGM Exporter | `nvidia/dcgm-exporter:4.8.0-4.10.0` | 9400, perfil `gpu` |

Pacotes Node, alinhados à API 1.9 porque o SDK de trace estável ainda não aceita a API 1.10: `@opentelemetry/api@1.9.1`, `sdk-trace-base@2.12.1`, `sdk-metrics@2.12.1`, `resources@2.12.1`, `sdk-logs@0.223.2` e os três exportadores OTLP HTTP `0.223.2`. Não há autoinstrumentação. A voz Python não ganhou dependência.

## Instalação e configuração

```bash
npm install
npm run build
npm run observability:up
```

A subida padrão usa `infra/observability/.env.example`. Para uma senha local diferente, copie esse arquivo para `infra/observability/.env`. O `.env` permanece fora do Git. A senha de exemplo é `moah-local`, usuário `admin`.

No processo do MOAH:

```bash
MOAH_OBSERVABILITY_ENABLED=true
MOAH_LOG_LEVEL=info
MOAH_OTEL_ENDPOINT=http://127.0.0.1:4318
MOAH_OTEL_SERVICE_NAME=moah
MOAH_OBSERVABILITY_DEBUG=false
MOAH_OTEL_FLUSH_MS=250
```

`MOAH_OBSERVABILITY_DEBUG=true` só baixa o nível mínimo do log para `debug`. Continua valendo a lista de atributos permitidos: não entram fala, áudio, prompt, resposta do modelo, token, cabeçalho de autorização, conteúdo de reunião, código analisado nem dado da Imex.

Perfis opcionais, fora da subida padrão:

```bash
npm run observability:up -- --profile hardware
npm run observability:up -- --profile gpu
```

## Acesso e dashboards

Grafana: <http://127.0.0.1:3001>. Os seis painéis da pasta MOAH são provisionados dos JSON em `infra/observability/grafana/dashboards/`. A variável **Origem** separa execução (`synthetic=false`) da sonda (`synthetic=true`).

| Painel | O que mostra |
| --- | --- |
| MOAH \| Visão geral | sessões, interações, sucesso, erro, latência média e P95, modelo e ferramentas |
| MOAH \| Pipeline de voz | ativações, captura, transcrição, interpretação, execução, síntese e turno |
| MOAH \| Inteligência artificial | inferências, duração, tokens, contrato, conexão, fallback, decisões |
| MOAH \| Agentes e ferramentas | agente, ferramenta, duração, bloqueio e delegação |
| MOAH \| Erros e diagnóstico | categoria, falhas recentes, `traceId` e `sessionId` |
| MOAH \| Hardware | CPU, memória e disco do Node Exporter; GPU só com o perfil `gpu` |

No log, o `traceId` abre o trace no Tempo. A consulta por sessão filtra o corpo JSON; não cria série por conversa.

## Como investigar

Uma conversa: no painel de erros, cole o `sessionId` do log. Os eventos daquela sessão aparecem juntos. O `traceId` de um turno abre as etapas no Tempo: `voice.turn`, `audio.capture`, `speech.transcribe`, `dialogue.interpreted`, `llm.inference`, `tool.execute`, `agent.execute`, `speech.synthesize`.

Falha de inferência: filtre `moah_llm_errors_total` por `category`. As categorias são `conexao`, `timeout`, `autenticacao`, `http`, `contrato_invalido`, `resposta_invalida`, `modelo_indisponivel`, `configuracao_invalida`, `falha_inferencia` e `cancelado`. O `codigoTransporte` continua no log quando o provedor informa o HTTP; ele não vira label. Uma resposta que passou no parser não é, por isso, semanticamente correta.

Contexto: `context` no log só aceita `selecionado`, `ausente`, `erro` ou `nenhum`. O nome do catálogo não entra. Erro de contexto incrementa `moah_dialogue_context_errors_total`.

Delegação ao Cursor: `agent.execute` e `agent.duplicate` com `agent=cursor` e `tool=review_us`. Duplicidade evitada não inclui o número da US. Os testes não disparam review real.

Gargalo: compare o P95 de `moah_voice_stage_duration_seconds` por `stage` com `moah_llm_request_duration_seconds` e `moah_tool_execution_duration_seconds`. A duração da ferramenta de agenda, quando registrada pelo diálogo, usa o relógio do turno inteiro.

## Retenção, desligamento e remoção

Loki e Tempo guardam 168 h. Prometheus guarda 7 dias. Os volumes são `grafana-data`, `loki-data`, `tempo-data`, `prometheus-data` e `alloy-data`.

```bash
npm run observability:down
```

Esse comando não apaga volume. Para remover também os dados locais:

```bash
npm run observability:down -- -v
```

Desligar a telemetria da aplicação é retirar `MOAH_OBSERVABILITY_ENABLED` ou deixá-la diferente de `true`. A stack pode ficar no ar ou parada; o assistente não depende dela.

## Comandos

```bash
npm run observability:up
npm run observability:down
npm run observability:status
npm run observability:logs
npm run observability:doctor
```

O doctor confere Docker, containers, Grafana, datasources, dashboards, Loki, Prometheus, Tempo e Alloy, envia uma sonda com `synthetic=true` e `model=probe`, e consulta os três armazenamentos. Falha do núcleo sai com código diferente de zero. Perfil de hardware ausente e runtime NVIDIA ausente são aviso.

A sonda precisa de `npm run build` antes, porque lê `dist/`.

## Limitações conhecidas

- Grafana 13.4.0 estourou 256 MiB ao carregar os plugins. O limite do container ficou em 512 MiB. Na validação de 12/12/2026 o uso ficou em cerca de 326 MiB.
- O Docker desta máquina não tem runtime NVIDIA. O perfil `gpu` não foi iniciado e o driver não foi alterado. CPU, memória e disco foram lidos do Node Exporter (`node_memory_MemTotal_bytes` = 33520594944) e o container foi parado em seguida. Os painéis de GPU ficam em “Sem dados” até o toolkit existir.
- Tempo 3.1 não aceita mais as chaves `ingester` e `compactor`. A retenção de 7 dias está em `backend_worker.compaction.block_retention`.
- Histograma explícito em delta é descartado pelo exportador Prometheus do Alloy. A série de latência é histograma nativo exponencial. A média usa `histogram_sum` e `histogram_count`, não `_sum`/`_count` clássicos. O P95 precisa de pelo menos duas amostras na janela.
- O diagnóstico antigo em stderr (`evento=dialogo`) continua igual e só sai quando já saía. A telemetria nova não escreve em stdout nem stderr.
- Uma exceção inesperada no laço Python ainda fecha o turno como `success` no `finally`. Falha de saudação ou de síntese entra como `falha_inferencia`, sem a mensagem da exceção.
- Tokens e tokens por segundo só entram quando o provedor os devolve. Não são estimados pelo relógio da CLI.
- Não houve sessão de microfone nem inferência real do Ollama nesta entrega. A sonda e o turno determinístico “Que horas são?” comprovam o caminho; não comprovam o headset.
