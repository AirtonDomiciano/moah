# Execução — avisos proativos da agenda Imex

- Data e fuso: 30/11/2026, America/Sao_Paulo
- Responsável/ferramenta: Cursor, neste capítulo
- Prompt: pedido de Airton nesta conversa, capítulo 6 do MOAH-043
- Commit do prompt: ainda sem commit deste recorte
- Execução anterior relacionada: [2026-11-30-004](2026-11-30-004-resumo-rotina-imex.md)
- Estado: concluída no teste automático; o JBL do aviso fica para Airton
- Escopo solicitado: ao abrir o laço Imex, consultar a agenda do dia, repetir de hora em hora, guardar cache local fora do Git e anunciar 10 minutos e 2 minutos antes do início. Reusar a fila e a coordenação de fala. Isolar o domínio. Manter a voz Faber. Sem Gmail e sem alterar eventos no Google.

## Ambiente sanitizado

Diretório temporário da suíte. Agenda simulada por HTTP, com token sintético e relógio controlado. Nenhum microfone, JBL, token real, calendário real ou memória real entrou no teste. Nenhuma reunião foi criada na conta Google.

## Resultado

`moah voz uso --dominio imex` consulta o dia civil no fuso configurado ao iniciar e de hora em hora. O cache fica em `$MOAH_DATA_DIR/agenda/imex-AAAA-MM-DD.json`. Os avisos entram na fila `aviso_agenda` e esperam o mesmo intervalo do lembrete: captura, saudação e resposta terminam antes da fala. A frase usa o título devolvido e o tempo que ainda falta. O padrão é 10 e 2 minutos. `agenda.avisos.habilitado` e `agenda.avisos.antecedenciasMinutos` mudam esse comportamento.

Evento novo, horário alterado e evento ausente atualizam os avisos pendentes. Aviso já entregue permanece entregue depois de uma nova consulta. Ocorrências recorrentes recebem avisos separados. Dia inteiro fica de fora. Se a reunião aparece faltando menos de 10 minutos, sai um aviso com o tempo real e o de 2 minutos continua quando esse instante ainda está no futuro. Os dois não saem juntos. Reunião já iniciada não é anunciada. Na virada do dia o cache anterior sai. Se a consulta falha, o último cache válido daquele dia permanece, o estado fica desatualizado e a nova tentativa espera cinco minutos. O laço pessoal não consulta essa agenda.

A voz do laço não foi alterada. Continua a Faber gravada em `voz.sintese`.

## Arquivos e decisões

`src/application/agenda-notices.ts` consulta, grava o cache e mantém a fila. `scripts/voz/agenda_avisos.py` e `scripts/voz/lembrete_sessao.py` falam no mesmo ponto do lembrete. `scripts/voz/escutar.py` dispara a consulta no laço Imex. O teste está em `tests/agenda-notices.test.ts`. A decisão está na [ADR 0018](../../docs/arquitetura/decisoes/0018-avisos-proativos-da-agenda.md).

## Validação

- `npm run typecheck` passou.
- `npm test` passou: 122 testes, 0 falhas. Os casos novos usam HTTP simulado e relógio controlado. Cobrem início, atualização horária, evento novo, alteração de horário, cancelamento, recorrência, reinício sem duplicar aviso entregue, virada do dia e falha de rede. O domínio pessoal não dispara a consulta. O worker da fila não conclui `aviso_agenda`.

Prova manual no JBL: não executada nesta rodada.

## Roteiro para o JBL

Crie você mesmo, na agenda da conta Imex, uma reunião com horário de início daqui a cerca de 12 minutos. O título pode ser dito em voz alta. Dia inteiro não serve para este aviso.

Com o laço no mesmo domínio e a conta já conectada:

```bash
npm run moah -- voz uso --dominio imex
```

Deixe o laço aberto, sem pedir a agenda. Por volta de 10 minutos antes, a Faber deve dizer “Airton, sua reunião … começa daqui a 10 minutos.” Por volta de 2 minutos antes, a mesma forma com “2 minutos.” Se a reunião for criada faltando menos de 10 minutos, a primeira fala usa o tempo que ainda falta e a de 2 minutos continua se der tempo. Se você estiver no meio de uma conversa, o aviso espera a resposta terminar.

Se a consulta falhar, o console mostra `agenda=desatualizada` e o MOAH não narra o erro. Uma mudança feita no Google depois da última consulta pode só aparecer na hora seguinte. Fechar o laço ou desligar o computador corta a fala.

Para desligar os avisos, em `config.json`:

```json
"agenda": { "quietStart": "22:00", "quietEnd": "07:00", "avisos": { "habilitado": false } }
```

Guarde `ok` ou `agenda=desatualizada`, e a quantidade de avisos ouvidos. Se o título for privado, ele fica de fora do relatório.

## Limitações e próximo passo

O capítulo 6 fica aguardando o relato do JBL. Este recorte não fecha os seis capítulos do MOAH-043. Gmail continua fora. O aviso não altera o evento no Google.

## Referência da implementação

Ainda sem commit deste recorte. A base é `ea4ae56`.
