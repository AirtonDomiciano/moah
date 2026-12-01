# Execução — resumo falado da rotina Imex

- Data e fuso: 30/11/2026, America/Sao_Paulo
- Responsável/ferramenta: Cursor, neste capítulo
- Prompt: pedido de Airton nesta conversa, Prompt 08 do MOAH-043
- Commit do prompt: ainda sem commit deste recorte
- Execução anterior relacionada: [2026-11-30-003](2026-11-30-003-pendencias-checkpoint-voz.md)
- Estado: concluída no teste automático; o JBL da frase fica para Airton
- Escopo solicitado: “como está meu dia?” no domínio `imex` reúne agenda de hoje, pendências e último checkpoint, com o projeto identificado. Fala curta, só com o que a consulta devolveu. Fonte indisponível não esconde as outras. Ausência de registro é diferente de falha. Isolamento de domínio e voz Faber. Sem saudação automática, sem integração nova e sem modelo novo.

## Ambiente sanitizado

Diretório temporário da suíte. Registros sintéticos de atividade, pendência e checkpoint. Agenda Google simulada por HTTP, com token sintético. Nenhum microfone, JBL, token real ou memória real entrou no teste.

## Resultado

`moah voz pedido` trata “como está meu dia?” como o resumo do domínio da sessão. A agenda reutiliza a consulta de hoje. Pendências e checkpoint reutilizam as mesmas leituras da voz. Com dados, a fala diz os horários e títulos devolvidos, as descrições das pendências e o checkpoint mais recente, com o nome do projeto. Sem registro, diz que não há reunião, pendência ou checkpoint. Se a agenda falha ou a conta está desconectada, a fala diz que a agenda ficou indisponível e continua com os registros locais. A pergunta que mistura pendência, resumo e checkpoint continua recusada. O comando `resumo` com data explícita permanece outra consulta.

A voz do laço não foi alterada. Continua a Faber gravada em `voz.sintese`. Não há saudação de início do dia.

## Arquivos e decisões

`src/application/day-routine.ts` monta a fala. `src/cli/voz.ts` encaminha `voz pedido` por esse caminho, o mesmo que o laço usa. O teste está em `tests/day-routine.test.ts`. A decisão está na [ADR 0017](../../docs/arquitetura/decisoes/0017-resumo-falado-do-dia.md).

## Validação

- `npm run typecheck` passou.
- `npm test` passou: 113 testes, 0 falhas. Os casos novos usam registros sintéticos no domínio `imex` e confirmam que pessoal e Aluai não entram na fala. A agenda com eventos usa HTTP simulado. A falha de rede e a conta desconectada deixam a leitura local na mesma resposta.

Prova manual no JBL: não executada nesta rodada.

## Roteiro para consultar

Com textos que possam ser ditos em voz alta:

```bash
npm run moah -- registrar atividade --dominio imex --projeto review --texto "Atividade sintética" --acao "Revisar o contrato sintético"
npm run moah -- checkpoint --dominio imex --projeto review --resumo "Checkpoint sintético do review" --proximo "seguir o teste"
```

Consulta sem microfone:

```bash
npm run moah -- voz pedido --dominio imex --texto "Como está meu dia?"
```

A resposta traz três partes. Sem conta Google, a agenda fica indisponível e as pendências e o checkpoint locais continuam na fala. Sem registros, a fala diz que não há pendência nem checkpoint. Isso é ausência, não falha de consulta.

No JBL, o laço precisa ser o mesmo domínio:

```bash
npm run moah -- voz uso --dominio imex
```

Chame o MOAH e pergunte “como está meu dia?”. A voz continua a Faber já configurada. Se o Piper falhar, o laço usa espeak e o console mostra `erro=`.

Guarde, para cada fonte, `ok`, vazio, indisponível ou falha. Se o texto for privado, ele fica de fora do relatório. Não anote título de evento real, token nem identificador de conta.

## Limitações e próximo passo

O capítulo 5 do MOAH-043 continua aberto: este recorte não fecha o módulo nem ouve o alto-falante. A conversa por texto com o simulador não usa esta frase. A mistura de pendência, resumo e checkpoint continua recusada.

## Referência da implementação

Ainda sem commit deste recorte. A base é `4c4c5ab`.
