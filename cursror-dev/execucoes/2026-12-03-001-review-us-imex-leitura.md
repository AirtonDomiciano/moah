# Execução — leitura da skill review-us-imex

- Data e fuso: 03/12/2026, horário de São Paulo
- Responsável/ferramenta: Cursor, conversa nova no workspace do MOAH
- Prompt: pedido direto de Airton, capítulo único do MOAH-019
- Commit do prompt: não há prompt versionado; HEAD de partida `35dfca4`
- Execução anterior relacionada: publicação já existente no card 28826, conversa do workspace da retaguarda em 02/12/2026
- Estado: parcial
- Escopo solicitado: validar a execução direta da skill antes de ligá-la ao runtime, só com leitura

## Ambiente sanitizado

Debian. Cursor 3.26.16. O MCP `user-devops-imex` respondeu nesta conversa. O namespace `plugin-x-harness-x-harness-imex` não está entre os MCPs deste workspace; a consulta ao servidor `arch.imex.com.br` não ocorreu aqui. As regras foram lidas na cópia local do corpus de arquitetura, arquivos `PB-0014-code-review-imex-web.md` e `CODE-REVIEW-OUTPUT.md` do produto de retaguarda. `@cursor/sdk` não está instalado no MOAH. `cursor agent --help` imprimiu o uso depois de avisar uma instalação do agente de linha de comando; nenhum prompt foi enviado.

A skill `review-us-imex` não apareceu no catálogo de skills desta conversa. O store pessoal indicado para esta sessão não contém o arquivo. O `SKILL.md` encontrado está em outro store de agente, fora do catálogo injetado.

## Resultado

Nesta rodada não houve comentário novo nem mudança de voto. A leitura do card 28826, no projeto Metanet, achou três pull requests ativos, todos ainda ligados ao card:

| Repositório | PR | Threads de review já publicadas | Voto atual de Airton |
| --- | --- | --- | --- |
| BackendWeb_atxdados | 11349 | 74902 em 02/12/2026 13:48 UTC | 10 (Approved), depois de um -5 em 02/12 |
| RetaguardaWeb_servidor-nest | 11350 | 74910 em 02/12/2026 13:48 UTC e 75205 em 03/12/2026 | 10 (Approved), depois de um -5 em 02/12 |
| RetaguardaWeb_angular-client | 11351 | 74911 em 02/12/2026 13:49 UTC | 10 (Approved) desde 02/12/2026 13:52 UTC |

A conversa de 02/12/2026 publicou esses três relatórios e tentou `WaitingForAuthor` nos três. O Azure recusou o voto porque os PRs não tinham revisor. O JSON daquela conversa marcou `executed: true`, `decision: waiting_for_author` e `vote: PendingReviewerAssignment`, com gates `dba`, `permissoes` e `deploy`. Os votos 10 e -5 posteriores não são desta rodada.

O `PB-0014` pede decisão de merge no relatório (bloquear, ajustar ou aprovar com ressalvas), gates humanos para fiscal, permissão, configuração, deploy e contrato público, e proíbe propor merge automático quando o `PB-0015` exige DBA. Nem o playbook nem o `CODE-REVIEW-OUTPUT` citam `WaitingForAuthor`. A skill instalada manda esse voto por padrão, com exceção só se o usuário pedir aprovação na ausência de achado crítico ou de atenção. O contrato do MOAH dizia o mesmo e foi ajustado nesta rodada para registrar o voto aplicado, sem impô-lo.

A ponte não foi executada. O runtime do MOAH não chama `cursor agent`, o SDK nem a skill.

## Arquivos e decisões

- `skills/code-review-imex/SKILL.md`: o contrato deixa de fixar `WaitingForAuthor`.
- `skills/README.md`, `ideias.md`, `docs/retomada.md` e este relatório.
- Nenhum ADR novo. A governança citada é a do corpus da IMEX, não uma decisão do MOAH.

## Validação

Consultas somente leitura: card 28826 com relações; metadados dos PRs 11349, 11350 e 11351; threads cujo autor exibido é Airton Domiciano. Conferência do catálogo de skills e dos namespaces MCP desta conversa. Leitura local de `PB-0014` e `CODE-REVIEW-OUTPUT`. `cursor --help` e `cursor agent --help`.

Não rodei a skill de ponta a ponta, não publiquei relatório e não alterei voto.

## Limitações e próximo passo

Esta conversa, aberta no MOAH, não carrega a skill nem o MCP de arquitetura. Por isso não prova que uma conversa nova em outro workspace reconheceria a skill. A cópia local do corpus não substitui uma chamada ao MCP.

Menor recorte seguinte: no workspace em que os dois MCPs já aparecem, invocar `cursor agent --print --mode ask --output-format json` com um prompt que só identifique os PRs do card e devolve o JSON, sem comentar e sem votar. O aceite é o processo terminar e o JSON citar os três PRs. Publicar e votar ficam fora desse recorte. Antes disso, alinhar a skill instalada ao `PB-0014`, para ela deixar de votar `WaitingForAuthor` sempre.

## Referência da implementação

Commit pendente. Integração automática não executada.
