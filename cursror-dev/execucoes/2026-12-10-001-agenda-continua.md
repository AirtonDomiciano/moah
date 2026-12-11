# Consulta de agenda com continuidade entre turnos

A sessão de voz de 11/12/2026 mostrou que este recorte não cobria `valor` em objeto. A correção está em [2026-12-11-001](2026-12-11-001-agenda-parametros.md).

Data: 10/12/2026. Origem: pedido explícito de Airton nesta sessão, a partir do teste real em que “Tenho alguma reunião hoje?” recebeu “De qual data?”, a data repetida não foi aproveitada e o modelo afirmou uma reunião com Yogurt às 15h sem consulta no diagnóstico. Não há issue correspondente. [#2](https://github.com/AirtonDomiciano/moah/issues/2) e [#3](https://github.com/AirtonDomiciano/moah/issues/3) não cobrem este recorte.

## Causa

Com provedor conectado, `executeDialogueTurn` falava o JSON do modelo antes de validar a agenda. Um esclarecimento “De qual data?” era dito mesmo com “hoje” na fala, e a sessão não guardava data nem domínio. O turno seguinte era outra interpretação, sem completar o pedido. Uma etapa `responder` com compromisso e horário era falada sem passar por `consultar_agenda`.

## Correção

O código passa a guardar o pedido de agenda na sessão. “Hoje”, “amanhã” e “ontem” saem do relógio e do fuso; uma data dita por extenso também entra. O domínio só vale quando o usuário o nomeia e ele é o domínio da sessão. A política existente recusa outro domínio, sem trocar a sessão e sem consultar. A fala do compromisso usa os eventos da consulta. Agenda vazia, conta desconectada e falha continuam separadas. Texto do modelo que afirma reunião ou horário não é falado se a consulta não ocorreu. O diagnóstico ganha `consultaAgenda`, `resultadoAgenda` e `quantidade`, sem título, link ou credencial.

Fora desta sessão de diálogo, `answerAgendaQuestion` continua consultando o domínio recebido. Não houve aprendizado persistente, mudança de review, conector novo nem retreino.

## Verificações

- `npm run typecheck`: passou.
- `npm test`: passou. Arquitetura com 55 dependências legadas; a suíte Node ficou em 187 testes, todos passaram. Os cinco testes novos usam relógio fixo em 10/12/2026, `America/Sao_Paulo`, provedor simulado e HTTP simulado.
- `scripts/voz/test_diagnostico_modelo.py`: 3 testes passaram. O `python3` do shell não tem `numpy`; a ponte foi carregada com um módulo vazio nesse nome. O teste não chama `numpy` nem abre microfone.

Não houve consulta à agenda Google real nem prova no JBL.

## Limitações

- A prova no microfone e na agenda conectada continua em aberto.
- “Hoje” prevalece sobre outro dia dito na mesma fala. Uma data sem “hoje”, como “10 de dezembro”, usa o ano civil do relógio.
- O pedido pendente sai da sessão no encerramento. Não há memória persistente deste pedido.
- A ponte de voz só republica os campos novos do diagnóstico; o processo em execução precisa desta versão.
