# Operação — executar e acompanhar

Responsabilidade: execução local, limitações, medições e recuperação.

- [Executar a CLI e configurar dados/fuso](../../README.md#cli-de-memória-de-trabalho).
- [Conversa por texto](conversa.md): caminho da mensagem, troca de modelo e diagnóstico.
- [Governança](governanca.md): proposta, aprovação, pausa e investigação de uma negação.
- [Armazenamento](armazenamento.md): volume, backup, restauração e migração explícita.
- [Serviço](servico.md): fila local, saúde e recuperação.
- [Agenda](agenda.md): fonte sintética e lembretes sem modelo.
- [Reuniões](reunioes.md): importação de transcrição em texto.
- [Avisos de reunião](avisos-reuniao.md): agenda Imex, fala em segundo plano e participação.
- [Yogurt](yogurt.md): consulta local de reuniões gravadas no Yogurt. A gravação continua manual.
- [Review IMEX](review-imex.md): delegação de análise de US ao Cursor Agent. Publicação e voto ainda não saem da CLI.
- [Descoberta de recursos](workspace-discovery.md): varredura do SSD, catálogo e diagnóstico do Cursor IMEX.
- [Voz](voz.md): ativação pelo nome; headset medido e nome falado ainda sem detector.
- [Relatório da primeira entrega](../../cursror-dev/execucoes/2026-10-28-001-prompt-00.md).
- [Relatório da conversa](../../cursror-dev/execucoes/2026-10-29-001-prompt-11.md).
- [Lições aprendidas](licoes/README.md): problemas reais e correções.
- [Métricas](metricas.md): o que medir e como registrar evidências.
- [Observabilidade](observabilidade.md): Grafana, Loki, Tempo e Prometheus locais. O assistente funciona com essa stack desligada.

A CLI já tem implementação registrada. O serviço local, a agenda sintética e a importação de transcrição têm recorte testado no prompt 15. Voz, conector real de agenda e o modelo local continuam pendentes. Não repetir comandos de instalação ou recuperação que não tenham sido validados no ambiente relevante.
