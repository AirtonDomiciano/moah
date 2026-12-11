# Parâmetros de agenda entre turnos

Data: 11/12/2026. Origem: pedido explícito de Airton, a partir do teste de voz em que os turnos seguintes a “quais são minhas reuniões hoje?” caíram em `contrato_invalido`, com `consultaAgenda` `nao`. Não há issue correspondente. [#2](https://github.com/AirtonDomiciano/moah/issues/2) e [#3](https://github.com/AirtonDomiciano/moah/issues/3) não cobrem este recorte. A lista pública aberta em 11/12/2026 também não tem outro item deste capítulo.

## Causa

Com o modelo conectado, o qwen3.5 devolve a etapa `ferramenta` / `agenda` com `valor` em objeto, por exemplo domínio e filtro. O parser só aceitava `valor` string, descartava a etapa e a interpretação ficava vazia. O turno virava `contrato_invalido` e a fala de falha de conexão, sem aplicar a data já resolvida pelo relógio nem consultar. Um texto do modelo que afirma reunião e horário continuava podendo ser falado quando o contrato era válido e a fala não era uma consulta.

O formato foi visto no endpoint local, com histórico sintético, sem título, link ou token de agenda. Isso não é prova de microfone nem de agenda Google.

## Correção

O runtime lê data e domínio tanto de texto quanto de objeto. “Hoje”, “amanhã” e “ontem” saem do relógio e do fuso. O domínio do modelo só completa um pedido que ainda não tem domínio, e só se for o domínio da sessão; uma fala que já traz o dia continua pedindo o domínio. Outro domínio segue a política existente, sem trocar a sessão e sem consultar. A data já guardada não é substituída pelo filtro do modelo; “amanhã” dito pelo usuário troca essa data. Se o pedido está completo e o modelo pede a agenda de novo, a consulta roda outra vez e a fala usa os eventos devolvidos. Texto que afirma reunião ou horário não é falado. Se ele vem junto de uma despedida, a sessão encerra por essa despedida. O diagnóstico continua com `consultaAgenda`, `resultadoAgenda` e `quantidade`, sem título, link ou credencial.

Não houve aprendizado persistente, mudança de review, conector novo nem retreino.

## Verificações

- `npm run typecheck`: passou.
- `npm test`: passou. Arquitetura com 55 dependências legadas; a suíte Node ficou em 190 testes, todos passaram. Os testes de agenda usam relógio fixo em 10/12/2026, `America/Sao_Paulo`, provedor simulado e HTTP simulado. Cobrem objeto com domínio da sessão, objeto com outro domínio, correção para “amanhã”, nova consulta no turno seguinte, invenção de reunião sem consulta e despedida que não fala o compromisso.

Não houve consulta à agenda Google real nem prova no JBL.

## Limitações

- A prova no microfone e na agenda conectada continua em aberto.
- Se o modelo não devolver o domínio da sessão, uma fala que não contém o nome do domínio continua na pergunta do domínio.
- “Hoje” prevalece sobre outro dia dito na mesma fala. Uma data sem “hoje”, como “10 de dezembro”, usa o ano civil do relógio.
- O pedido pendente sai da sessão no encerramento. Não há memória persistente deste pedido.
- O processo em execução precisa desta versão; o `dist` anterior rejeitava o objeto.
