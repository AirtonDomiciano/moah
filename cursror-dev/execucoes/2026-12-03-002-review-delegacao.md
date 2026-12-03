# Execução — delegação de review ao Cursor Agent

- Data e fuso: 03/12/2026, horário de São Paulo
- Responsável/ferramenta: Cursor, conversa no workspace do MOAH
- Prompt: pedido direto de Airton, capítulo do MOAH-019
- Commit do prompt: não há prompt versionado; HEAD de partida `c55edfb`
- Execução anterior relacionada: [2026-12-03-001](2026-12-03-001-review-us-imex-leitura.md)
- Estado: parcial
- Escopo solicitado: transporte MOAH → Cursor IMEX → resultado, só análise, com teste simulado e conferência real sem review

## Ambiente sanitizado

Debian. Cursor 3.26.16. CLI do agente `2026.12.02-8b70b6c`. `cursor agent --help` mostra `--print`, `--mode ask` e `--output-format json`. O modo `ask` é descrito como somente leitura, sem edição nem execução de comando. `@cursor/sdk` não foi instalado.

`cursor agent status` respondeu `Not logged in`. Um prompt de uma palavra, com `--mode ask` e sem pedido de ferramenta, saiu com código 1 e a mensagem de autenticação na saída de erro. A saída padrão ficou vazia. Nenhum review foi pedido nesse prompt.

`cursor agent mcp list`, a partir do MOAH e do workspace `/media/projetos/IMEX/WEB/agent-code-review/ia-work`, listou `Azure MCP Server` e `devops-imex` como prontos. O servidor de arquitetura não entrou nessa lista. A skill `review-us-imex` não está nas pastas que o código da CLI varre. Há uma cópia fora delas. O texto não foi copiado para o MOAH.

## Resultado

A CLI ganhou `moah review contexto` e `moah review us <número>`. O envio real só ocorre depois da pré-checagem. O contrato deixou de exigir voto fixo e referência normativa fixa. O teste automático usa um processo simulado e falha se esse processo recebe `--force` ou `--yolo`. A suíte completa passou com 146 testes. Isso não é um review no Cursor IMEX.

`moah review us 1`, depois da configuração local do workspace, parou na pré-checagem. A saída marcou `enviado nao`. Não houve `--print` de review.

## Arquivos e decisões

- `src/application/review-delegation.ts`, `src/infrastructure/cursor-review.ts`, `src/cli/review.ts`, `src/domain/review.ts`, `tests/review.test.ts`
- `skills/code-review-imex/SKILL.md` e [ADR 0021](../../docs/arquitetura/decisoes/0021-delegacao-de-review-imex.md)
- Guia: [review IMEX](../../docs/operacao/review-imex.md)
- `review.workspace` ficou só em `~/.config/moah/config.json`

## Validação

`npm test`: 146 testes, nenhum falhou. `cursor agent status`, `cursor agent mcp list` e o prompt curto de autenticação, como acima. `npm run moah -- review contexto` e `npm run moah -- review us 1`.

Não houve comentário, voto nem alteração de código corporativo.

## Limitações e próximo passo

Sem `cursor agent login` e sem a skill numa pasta carregada pela CLI, o review não sai. O modo `ask` não foi provado contra escrita de MCP. `--approve-mcps` evita prompt interativo e não autoriza publicação.

Próximo passo, quando o login e a skill estiverem no lugar: `npm run moah -- review us <número>`.

## Referência da implementação

Commit pendente.
