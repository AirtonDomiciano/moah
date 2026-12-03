# Avisos de reunião com participação

- Data: 01/12/2026
- Prompt: pedido direto de Airton, capítulo 7 do MOAH-043
- Commit: pendente. A árvore de partida desta sessão tinha HEAD `2d10cf9`.
- Escopo: agenda Imex, avisos antes e depois do início, respostas por voz e detecção pela página do Meet

## O que já existia

O capítulo 6 consultava o dia no fuso configurado, gravava o cache fora do Git e enfileirava avisos de 10 e 2 minutos. A fala só saía com `moah voz uso --dominio imex`. Reunião já iniciada era descartada. Não havia pergunta de participação, adiamento, encerramento da ocorrência nem serviço de usuário que falasse sozinho.

## O que entrou

O mesmo tipo `aviso_agenda` agora também marca o início e os 5 minutos. A repetição sem resposta usa o intervalo e o limite da configuração. O estado da ocorrência separa aviso entregue, aviso confirmado pela resposta e participação. `moah reuniao acompanhar` fala e chama `notify-send` sem o nome MOAH. As cinco frases pedidas entram no pedido de voz. A extensão `extensao/meet-participacao` é o único detector automático.

A API do Meet não foi integrada. A documentação oficial de 14/09/2026 diz que `conferenceRecords.list` devolve conferências passadas em que a conta é a organizadora. O guia de eventos de 26/10/2026 não entrega entrada e saída de participante para quem é só convidado. A leitura do Calendar não abre essa lista.

## Verificação

- `npm test`: 136 testes, 0 falhas. Inclui `tests/meeting-notices.test.ts` e `tests/agenda-notices.test.ts`, com HTTP simulado e relógio controlado.
- `npx tsc --noEmit` passou.
- Os autotestes de `scripts/voz/agenda_avisos.py` e `scripts/voz/lembrete_sessao.py` imprimiram `ok`. O `python3` do shell não tem `numpy`; o autoteste foi carregado com um módulo vazio nesse nome e não abre microfone.

Não houve consulta à agenda real, fala no JBL, `notify-send` observado nem Chrome com a extensão. Isso não está aceito como funcionamento na máquina.

## Roteiro na máquina

1. Conferir a conta: `npm run moah -- conta google estado`. Se a Imex não estiver ligada, `npm run moah -- conta google conectar --dominio imex`.
2. Criar na agenda Google da Imex um evento de teste para daqui a 4 minutos, com link do Meet se quiser exercitar a extensão.
3. Em um terminal: `npm run moah -- reuniao acompanhar`.
4. Esperar a fala e a notificação. O título e o horário vêm da agenda. O link, se existir, fica na notificação.
5. Em outro terminal, com o microfone que o laço já usa: `npm run moah -- voz uso --dominio imex`. Dizer uma das frases: “já vou entrar”, “me lembra daqui a 2 minutos”, “já entrei”, “não vou participar hoje” ou “encerra os avisos dessa reunião”.
6. Para o serviço: `npm run moah -- reuniao servico instalar`, depois `systemctl --user daemon-reload`, `systemctl --user enable --now moah-reunioes.service` e `systemctl --user status moah-reunioes.service`. O log é `journalctl --user -u moah-reunioes.service -n 50 --no-pager`.
7. Para a extensão: carregar `extensao/meet-participacao` em `chrome://extensions` e rodar `npm run moah -- reuniao detector instalar --extensao <id>`. Entrar na chamada do mesmo código. Preparação e espera de admissão não encerram os avisos.

## Próximo passo

Repetir o roteiro com um evento real e anotar só o resultado (`ok`, `sem_conta`, `erro=`), sem título, token ou identificador da conta.
