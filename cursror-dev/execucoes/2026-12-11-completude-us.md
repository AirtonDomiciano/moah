# Capítulo — Análise de completude de US

Data: 11/12/2026. Origem: pedido explícito de Airton nesta conversa; criar branch e preparar o pedido “Analisa essa US se está completa”. Branch: `feature/analise-completude-us`. Base remota consultada: `7a8b1897fbc99fd33554839a6990afd3f899dcf4` (main). Não houve criação de issue remota nesta rodada; não atribuir número fictício.

## Entrega

Intenção distinta de code review, com esclarecimento do número, suporte a número/link, isolamento no domínio imex, contexto temporário e nova execução no pedido “analisa novamente”. Reutiliza a porta ReviewExecutor/ReviewProbe, contrato JSON, pré-checagem e modo ask existentes. Não cria outra integração Azure nem armazena PAT. Consulta ao MCP continua responsabilidade do Cursor IMEX.

Auditoria verifica destinos, equivalência da correção, RC vigente, aprovações, políticas, dependências, justificativas, campos e evidências. Retorna pendências/incertezas em vez de tratar auditoria concluída como US aprovada.

A referência de regras empresariais e os exemplos reais permanecem privados e fora do Git. O adaptador exige `MOAH_IMEX_ACCEPTANCE_RULES`, arquivo absoluto existente, não vazio, até 120 KB. Sem isso não inicia auditoria. Guia: [operação](../../docs/operacao/completude-us.md).

## Verificação real desta execução

- `npm run typecheck`: passou.
- `npm test` pelo Node 22.24.0 (`npm exec --yes --package=node@22 -- npm test`): arquitetura sem novas exceções; 3 testes arquiteturais passaram. Testes comportamentais: **187 total, 180 passaram, 7 falharam**.
- Baseline isolada do mesmo commit de origem, mesmo Node 22: **182 total, 175 passaram, 7 falharam**. Os nomes das falhas são os mesmos; nenhuma falha nova.
- Recorte com `completeness.test`, `review.test` e `voice-dialogue.test`, Node 22: **22 passaram, zero falhas**.
- Os 5 testes novos cobrem roteamento, origem numérica/link, alvo ausente/múltiplo, intenção de escrita, instruções de auditoria, execução fresca com novo ID, isolamento, CLI de texto e referência privada inválida.
- Ambiente padrão tinha Node 24.24.0, fora da faixa declarada. A primeira suíte nesse runtime falhou em 40 casos também presentes na base; não é a validação de referência. Repetido com Node 22 conforme acima.
- Falhas da base incluem dependências locais de áudio/runtime, sockets negados e cenários de CLI/conversa. Não foram corrigidas por serem fora do capítulo.
- `git diff --check`: passou antes da publicação.

## Não validado

Não foi chamado Cursor real nem MCP nesta entrega; testes usam executor/artefatos sintéticos. Não houve consulta a dados reais, escrita em Azure, configuração no Debian pessoal, modelo GPU ou prova no JBL. O arquivo privado precisa ser instalado na máquina de execução. Nenhum merge automático desta branch.

## Próximo passo

Usar o guia operacional para configurar a referência privada e executar a consulta por texto. Comparar com Azure; depois validar fala, repetição atualizada e nova sessão sem alvo herdado. Só registrar prova de integração/hardware após essa execução.

Commit sugerido: `feat(imex): analisar completude de US via Cursor em modo leitura`.
