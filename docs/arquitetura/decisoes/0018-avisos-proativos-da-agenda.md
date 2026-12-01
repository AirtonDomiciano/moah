# ADR 0018 — Avisos proativos da agenda Imex

- Data: 30/11/2026
- Estado: aceita no teste automático. O JBL continua em aberto.
- Origem: pedido de Airton para o capítulo 6 do MOAH-043
- Relacionada: [ADR 0011](0011-agenda-sintetica.md), [ADR 0014](0014-lembrete-persistente.md) e [ADR 0015](0015-lembrete-no-turno.md)

## Contexto

A voz já lê a agenda Google quando Airton pergunta. Faltava o MOAH avisar, com o laço Imex aberto, que uma reunião está perto de começar. A fila e a espera de turno dos lembretes já existem. A agenda sintética continua outra fonte.

## Decisão

- `moah voz uso --dominio imex` consulta os eventos do dia civil no fuso configurado ao iniciar e de hora em hora. O laço pessoal não faz essa consulta.
- O resultado do dia fica em `$MOAH_DATA_DIR/agenda/imex-AAAA-MM-DD.json`, fora do Git. Na virada do dia o arquivo anterior sai e o dia novo é carregado.
- Cada reunião com horário ganha avisos na fila `aviso_agenda`, nos prazos de `agenda.avisos.antecedenciasMinutos`. A omissão é 10 e 2 minutos. `agenda.avisos.habilitado` desliga a consulta e os avisos pendentes.
- A fala usa o agendador local. O Google não é consultado a cada minuto e o evento não é alterado.
- A frase sai na voz já configurada, que segue a Faber: “Airton, sua reunião Daily começa daqui a 10 minutos.” O título é o que a agenda devolveu.
- Evento novo, horário alterado ou evento ausente atualiza os avisos pendentes daquela ocorrência. Aviso já entregue permanece entregue. Ocorrências recorrentes são tratadas uma a uma. Dia inteiro não entra nessa fila.
- Se a consulta encontra a reunião faltando menos que o maior prazo, sai um aviso com o tempo que ainda falta. O prazo menor continua se o instante dele ainda está no futuro. Os dois não são falados juntos. Reunião já iniciada não gera aviso.
- Captura, saudação e resposta terminam antes da fala. Na volta, o tempo restante é recalculado. Se a reunião já começou, o aviso é descartado.
- Se a consulta falha, o último cache válido daquele dia permanece e fica marcado como desatualizado. O console mostra `agenda=desatualizada` uma vez por episódio. A próxima tentativa espera cinco minutos. Não há fala de erro.
- Uma mudança feita no Google entre duas consultas pode passar despercebida. Com o laço fechado ou o computador desligado, não há fala.

## Alternativas

- Consultar o Google a cada minuto: a fala ficaria dependente da rede e repetiria a mesma leitura.
- Criar um serviço ou agendador paralelo: a fila e a espera de turno já cobrem a entrega.
- Anunciar também reunião de dia inteiro ou reunião já iniciada: o pedido limita o aviso ao começo que ainda está no futuro.

## Consequências

O teste automático usa relógio controlado e HTTP simulado. O JBL, com um evento criado por Airton, continua em aberto. O worker `servico processar` não conclui `aviso_agenda`. Gmail e as outras integrações permanecem fora deste capítulo.

## Validação

`tests/agenda-notices.test.ts` e o autoteste de `scripts/voz/lembrete_sessao.py`. Relato: [2026-11-30-005](../../../cursror-dev/execucoes/2026-11-30-005-agenda-proativa-imex.md).
