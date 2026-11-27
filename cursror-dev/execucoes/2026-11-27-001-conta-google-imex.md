# Execução — identificação da conta Google Imex

- Data e fuso: 27/11/2026, America/Sao_Paulo
- Responsável/ferramenta: Cursor, neste capítulo
- Prompt: pedido de Airton nesta conversa
- Commit do prompt: pendente neste relatório; o commit da implementação segue o nome pedido
- Execução anterior relacionada: [2026-11-25-011](2026-11-25-011-agenda-google.md)
- Estado: concluída no código; o endereço real da Imex depende da escolha no navegador
- Escopo solicitado: mostrar o endereço vinculado ao domínio `imex`, separar o token da conta pessoal sem conectá-la, preservar o token antigo e não usá-lo na consulta Imex

## Ambiente sanitizado

A inspeção do arquivo local viu as chaves `refreshToken`, `accessToken`, `expiresAt` e `scope`. O escopo gravado é só `calendar.events.readonly`. Não há campo de endereço. O `clientId` e o `clientSecret` continuam os já presentes em `config.json`; a configuração não foi alterada. Nenhum token foi enviado à Google nesta rodada.

## Resultado

`moah conta google estado` mostra `imex.email` quando a conta desse domínio está vinculada. `moah conta google conectar --dominio imex` grava o token em `contas/google/imex.json`, com o endereço devolvido por `userinfo`. A consulta da agenda no domínio `imex` lê só esse arquivo. O caminho `contas/google/pessoal.json` existe no código, e o comando recusa conectar ou desconectar `pessoal`.

O arquivo antigo `contas/google.json` permanece no lugar e entra no estado como legado presente e não vinculado. O escopo antigo não devolve o endereço da conta, então a autorização nova acrescenta `userinfo.email` e abre o navegador com `select_account` para a escolha da conta. O cliente OAuth continua o que já está em `config.json`.

## Arquivos e decisões

`src/infrastructure/google/oauth.ts`, `src/application/agenda-voice.ts`, `src/cli/conta.ts`, `src/cli/help.ts`, `tests/agenda.test.ts`, `docs/operacao/voz.md`, `docs/retomada.md`, `ideias.md`. Nenhuma ADR nova. O calendário `google.calendarios.imex` continua por configurar; este capítulo não lista eventos reais.

## Validação

`npm run typecheck` e `npm test` terminaram com sucesso: 100 testes, 0 falhas. A suíte usa HTTP simulado. A API Google real não foi chamada. `moah conta google estado` no ambiente local mostrou `imex.email` vazio, `legado.presente` verdadeiro e `legado.vinculado` falso. O arquivo antigo continua com as mesmas chaves e o mesmo escopo.

## Limitações e próximo passo

Airton escolhe a conta Imex com `moah conta google conectar --dominio imex` e confere o endereço com `moah conta google estado`. Sem esse passo, `imex.email` fica vazio e a consulta Imex continua desconectada. A listagem do dia e a fala da agenda seguem no capítulo 1 de MOAH-043.

## Referência da implementação

Commit pedido: `feat(google): identifica e vincula conta ao dominio Imex`.
