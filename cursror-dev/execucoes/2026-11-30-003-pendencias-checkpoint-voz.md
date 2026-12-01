# Execução — pendências e checkpoint pela voz

- Data e fuso: 30/11/2026, America/Sao_Paulo
- Responsável/ferramenta: Cursor, neste capítulo
- Prompt: pedido de Airton nesta conversa, Prompt 07 do MOAH-043, capítulo 3
- Commit do prompt: ainda sem commit deste capítulo
- Execução anterior relacionada: [2026-11-30-002](2026-11-30-002-lembrete-turno.md), publicada em `c411dea`
- Estado: concluída no teste automático; o JBL da consulta fica para Airton
- Escopo solicitado: fala para pendências existentes e nenhuma pendência; checkpoint encontrado e nenhum checkpoint; consulta por projeto; projeto ambíguo pede esclarecimento e não escolhe. Isolamento do domínio `imex`. Sem escrita pela voz e sem integração nova. Dados sintéticos. Comandos de registro na CLI, roteiro curto no JBL e leitura depois do reinício.

## Ambiente sanitizado

Diretório temporário da suíte. Registros sintéticos de atividade, pendência e checkpoint. Nenhum microfone, JBL, token ou memória real entrou no teste.

## Resultado

`moah voz pedido` continua em `consultar_pendencias` e `consultar_checkpoint`. O domínio é o da sessão. Com itens, a fala diz as descrições. Com checkpoint, diz o texto e o próximo passo. Sem registro, diz que não há pendência ou checkpoint. O projeto citado filtra a mesma consulta. A comparação usa só os projetos daquele domínio. Dois nomes compatíveis pedem qual consultar e a ferramenta não é chamada. Registrar ou concluir pela frase continua indisponível. A pergunta que mistura pendência e checkpoint continua recusada.

O relato de Airton sobre o lembrete foi anotado em [2026-11-30-002](2026-11-30-002-lembrete-turno.md): o aviso esperou a resposta terminar e foi anunciado no JBL. Cancelamento e retomada depois do reinício não entram nesse relato.

## Arquivos e decisões

`src/application/voice-request.ts` monta a fala e o esclarecimento. `src/application/work-log.ts` e `src/infrastructure/repository.ts` limitam os nomes de projeto ao domínio da sessão. O teste está em `tests/voice-request.test.ts`. A decisão está na [ADR 0016](../../docs/arquitetura/decisoes/0016-consulta-falada-de-rotina.md).

## Validação

- `npm run typecheck` passou.
- `npm test` passou: 109 testes, 0 falhas. O caso novo registra dados sintéticos, consulta no domínio `imex`, confirma que o pessoal não entra na fala e repete a leitura em outro processo da CLI.

Prova manual no JBL: não executada nesta rodada.

## Roteiro para registrar e consultar

No domínio da Imex, com textos que possam ser ditos em voz alta:

```bash
npm run moah -- registrar atividade --dominio imex --projeto review --texto "Atividade sintética" --acao "Revisar o contrato sintético"
npm run moah -- checkpoint --dominio imex --projeto review --resumo "Checkpoint sintético do review" --proximo "seguir o teste"
```

Consulta sem microfone:

```bash
npm run moah -- voz pedido --dominio imex --texto "Quais são as pendências?"
npm run moah -- voz pedido --dominio imex --texto "Onde paramos no review?"
```

No JBL, o laço precisa ser o mesmo domínio:

```bash
npm run moah -- voz uso --dominio imex
```

Chame o MOAH e pergunte “quais são as pendências?”. Depois, “onde paramos no review?”. Sem registro, a fala diz que não há pendência ou checkpoint. Se dois projetos couberem no nome, a fala pede qual consultar.

Depois de reiniciar: encerre com Ctrl+C e abra de novo `npm run moah -- voz uso --dominio imex`. A mesma pergunta lê o SQLite. Também vale, sem microfone:

```bash
npm run moah -- voz pedido --dominio imex --texto "Onde paramos no review?"
```

Guarde `ok`, vazio ou ambíguo. Se o texto for privado, ele fica de fora do relatório.

## Limitações e próximo passo

A voz não grava pendência nem checkpoint. O capítulo 4 ainda é o laço diário no JBL com agenda, lembrete, pendência e checkpoint no mesmo domínio. Este relatório não ouviu o alto-falante.

## Referência da implementação

Ainda sem commit deste capítulo. A base é `c411dea`.
