# Observabilidade local com Grafana

Data: 12/12/2026. Pedido explícito de Airton para medir o comportamento atual do assistente, sem corrigir o motor de diálogo nem o Ultron. Não há issue correspondente. Branch `feature/observabilidade-grafana`, a partir de `913a947`. Sem merge na main e sem push.

## Escopo

Stack local em `infra/observability`, contrato de telemetria no domínio, exportação OTLP na infraestrutura e ganchos no pipeline de voz, no provedor e na delegação de review. A fala, o JSON de diagnóstico já existente e os argumentos da CLI permanecem. Documento de operação: [observabilidade](../../docs/operacao/observabilidade.md).

## Ambiente

Debian 13, Node 22, Docker 29.9.2, Compose v5.6.1. Imagens fixas: Grafana 13.4.0, Loki 3.7.11, Tempo 3.1.2, Prometheus v3.17.0, Alloy v1.22.1, Node Exporter v1.13.1. DCGM 4.8.0-4.10.0 está no Compose e não foi iniciado. O `docker info` não lista runtime NVIDIA. O driver da GPU não foi alterado.

Pacotes OpenTelemetry pinados na API 1.9.1. A combinação com API 1.10 quebrou a instalação: o `sdk-trace-base` estável exige API `<1.10`.

## Verificações executadas

- `npm run typecheck`: passou, depois dos ajustes de tipo em `sanitizeRaw` e `SimpleLogRecordProcessor`.
- `npm test`: passou. Arquitetura, build e 198 testes Node, 0 falhas. A suíte inclui `tests/observability.test.ts`.
- `PYTHONPATH=scripts/voz python3 -m unittest scripts/voz/test_observabilidade.py`: 2 testes, OK. Telemetria desligada não grava `MOAH_TRACE_ID`. O payload de teste não contém a fala nem o segredo.
- `npm run observability:up`: subiu Grafana, Loki, Tempo, Prometheus e Alloy, publicados só em `127.0.0.1`.
- `npm run observability:doctor`: na execução final, Docker, containers, Grafana, datasources, os seis dashboards, Loki, Prometheus, Tempo, Alloy e a sonda sintética passaram. Aviso de hardware e de runtime NVIDIA, sem falhar o comando.
- Consulta direta depois da sonda: Loki devolveu o JSON do evento `llm.inference` com `model=probe`. Prometheus tinha `moah_llm_requests_total{model="probe"}` e, após duas amostras, `histogram_quantile(0.95, sum(rate(moah_llm_request_duration_seconds[15m])))` = 0,001 s. Tempo listou traces com `service.name=moah`.
- Node Exporter no perfil `hardware`: `node_memory_MemTotal_bytes` = 33520594944, além de `node_cpu_seconds_total` e `node_filesystem_avail_bytes`. O container foi parado em seguida. O perfil `gpu` não subiu.
- Turno determinístico “Que horas são?”, provedor ausente, 20 repetições com telemetria desligada e 20 com o coletor local. As duas falas foram “São 12 horas e 0 minutos.” e `status=ok`. Média desligada 1,06 ms, incluindo o primeiro acesso ao SQLite. Média ligada 0,26 ms. O `flush` das 20 amostras no coletor levou 60,75 ms, abaixo do limite de 250 ms. O stderr `evento=dialogo` continuou saindo porque `categoria` é `modelo_indisponivel`; isso já era o contrato.

## Consumo observado no doctor

| Container | Uso | Limite |
| --- | --- | --- |
| Alloy | 71 MiB | 256 MiB |
| Grafana | 326 MiB | 512 MiB |
| Loki | 96 MiB | 512 MiB |
| Prometheus | 52 MiB | 384 MiB |
| Tempo | 151 MiB | 384 MiB |

Grafana 13.4.0 foi encerrado pelo limite de 256 MiB durante o registro dos plugins (código 137). O limite passou a 512 MiB e o container ficou `oom=false`.

## O que não foi validado

- Conversa no microfone, headset e síntese real.
- Inferência do Ollama com tokens devolvidos pelo provedor. O parser existe; esta execução não chamou o modelo.
- Clique nos painéis pelo navegador. O doctor confirmou o provisionamento e as consultas de Loki, Prometheus e Tempo.
- GPU, VRAM, temperatura e potência. Sem runtime NVIDIA no Docker.

## Limitações

Estão em [observabilidade](../../docs/operacao/observabilidade.md). A duração registrada para a ferramenta de agenda acompanha o relógio do turno. Uma exceção inesperada no laço Python fecha o turno como sucesso. Intenção registrada é o código operacional da decisão, não um juízo de que a interpretação estava semanticamente certa.
