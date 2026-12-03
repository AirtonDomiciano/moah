# ADR 0021 — Delegação de review da IMEX ao Cursor Agent

- Data: 03/12/2026
- Estado: aceita para o transporte e a pré-checagem; review real ainda não executado
- Origem: pedido de Airton para o fluxo MOAH → Cursor IMEX → resultado no MOAH, só em análise

## Contexto

O MOAH não deve ler credencial nem código corporativo. A skill `review-us-imex` e os MCPs da IMEX ficam no Cursor. Em 03/12/2026 a CLI `cursor agent` 2026.12.02-8b70b6c responde no Debian, com `--print`, `--mode ask` e `--output-format json`. O modo `ask` é somente leitura para edição e shell. Abrir a janela do Cursor não executa a tarefa.

Nesta data `cursor agent status` respondeu que não há login. `cursor agent mcp list` mostrou `devops-imex` pronto e não mostrou o servidor de arquitetura. A skill não está nas pastas que essa CLI varre.

## Decisão

A CLI do MOAH fala com `cursor agent` em modo `ask`, uma vez por execução. O workspace fica em `review.workspace`, fora do Git. O pedido leva identificador, domínio `imex`, número da US e escopo `analise`. A resposta só é aceita se repetir esses campos.

Antes de enviar, a CLI confere comando, autenticação, workspace, o nome `devops-imex` e o arquivo da skill nas raízes da CLI. Se a conferência falha, nenhum prompt sai. Timeout, JSON incompatível, cancelamento e encerramento sem resposta ficam sem reenvio.

A governança e qualquer voto futuro são do executor. Este contrato não cita uma norma obrigatória nem um valor de voto.

## Alternativas

O SDK `@cursor/sdk` não está instalado no MOAH e exigiria chave de API no processo. A CLI já instalada devolve JSON e basta para este capítulo. Automação por clique foi descartada porque a CLI existe.

Copiar a skill ou o `mcp.json` da IMEX para o repositório foi rejeitado.

## Consequências

Sem login, sem workspace ou sem a skill na pasta da CLI, `moah review us` para antes do prompt. O teste automático usa um executor simulado. Ele não substitui uma execução autenticada. O resultado não é gravado no banco.

## Validação

`tests/review.test.ts` cobre o transporte simulado, a recusa antes do envio e a ausência de reenvio. `moah review contexto` no Debian confirma o estado real do executor sem enviar review.
