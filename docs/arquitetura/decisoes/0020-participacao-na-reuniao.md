# ADR 0020 — Participação na reunião e avisos em segundo plano

- Data: 01/12/2026
- Estado: aceita no teste automático. Agenda real, JBL, notificação e extensão sem prova.
- Origem: pedido de Airton depois de perder uma reunião da Imex
- Relacionada: [ADR 0018](0018-avisos-proativos-da-agenda.md)

## Contexto

O capítulo 6 avisa 10 e 2 minutos antes, só com `moah voz uso --dominio imex` aberto, e descarta a reunião quando o horário chega. Faltava perguntar no início e cinco minutos depois, repetir sem resposta, aceitar uma resposta falada e parar quando Airton entra na chamada certa.

## Decisão

- A fila `aviso_agenda` continua. Cada ocorrência ganha, além dos avisos anteriores, um aviso no início e outro cinco minutos depois. Sem resposta, a repetição segue `agenda.avisos.repetirMinutos` e `agenda.avisos.limiteRepeticoes`. A omissão é 5 minutos e 3 repetições.
- `moah reuniao acompanhar` roda sem o nome MOAH. Fala na saída padrão do PipeWire, ou no nome configurado em `voz.saida`. O id numérico do dispositivo não entra na configuração. A notificação usa `notify-send`. A entrega da fala não marca o aviso como confirmado nem marca participação.
- As respostas continuam no laço que já entende o pedido depois do nome: “não vou participar”, “já vou entrar”, “me lembra daqui a X minutos”, “já entrei” e “encerra os avisos”. Elas afetam só a ocorrência. Não cancelam o evento, não recusam o convite e não desligam o MOAH.
- “Já vou entrar” adia o próximo aviso cinco minutos e deixa a participação desconhecida. “Já entrei” confirma a participação. Encerrar os avisos não afirma entrada nem ausência.
- A consulta `conferenceRecords.list` do Meet, documentada em 14/09/2026, devolve conferências passadas e só aquelas em que a conta é a organizadora. O guia de eventos do Workspace, de 26/10/2026, limita o convidado a `conference.v2.started` e `transcript.v2.fileGenerated`. Isso não diz que Airton entrou. A leitura do Calendar não concede a lista de participantes. Por isso não há um segundo cliente da API do Meet.
- A participação automática vem da extensão `extensao/meet-participacao`. Ela só trata a página `meet.google.com` e distingue preparação, espera de admissão, chamada e saída. Só o estado `chamada`, estável e com o código do evento, encerra os avisos. Os outros estados e a ausência de mensagem deixam a participação desconhecida. O anfitrião nativo só aceita a mensagem curta com os campos previstos. A extensão não lê áudio, vídeo nem conversa.
- O estado da ocorrência fica em `$MOAH_DATA_DIR/agenda/ocorrencias-imex.json`, fora do Git. Um processo reserva o aviso antes de falar. Reunião já terminada não é despejada. Convite recusado e evento cancelado tiram os avisos sem serem tratados como prova de ausência.

## Alternativas

- Consultar a API do Meet em paralelo com a extensão: seriam dois detectores, e o da API não atende o convidado.
- Considerar a aba aberta ou o microfone em uso como entrada: os dois acontecem na tela de preparação.

## Consequências

O teste automático usa relógio controlado e HTTP simulado. Não houve evento real, fala no JBL nem Chrome com a extensão. Sem a conta Google da Imex, o acompanhamento registra `sem_conta` e não inventa a agenda. Com o computador desligado, não há fala.

## Validação

`tests/meeting-notices.test.ts`, `tests/agenda-notices.test.ts` e os autotestes de `scripts/voz/agenda_avisos.py` e `scripts/voz/lembrete_sessao.py`. Relato: [2026-12-01-002](../../../cursror-dev/execucoes/2026-12-01-002-avisos-reuniao.md).
