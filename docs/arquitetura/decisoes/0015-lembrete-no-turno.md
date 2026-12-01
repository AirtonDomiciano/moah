# ADR 0015 — Lembrete coordenado com o turno de voz

- Data: 30/11/2026
- Estado: aceita no teste automático. No JBL, Airton relatou em 30/11/2026 que o lembrete esperou a resposta terminar e foi anunciado. Cancelamento e retomada depois do reinício continuam sem relato manual.
- Origem: pedido de Airton para coordenar o lembrete com o turno de voz, no recorte do MOAH-043
- Relacionada: [ADR 0014](0014-lembrete-persistente.md)

## Contexto

O aviso do lembrete local já saía na espera da ativação, com o microfone fechado, pela fila `jobs`. Faltava garantir que um prazo vencido no meio do turno não entrasse na saudação nem na resposta, e que a frase guardada antes do aviso acompanhasse alteração ou cancelamento.

## Decisão

- O anúncio continua o mesmo: a espera da ativação consulta a fila e, com o microfone fechado, reproduz na voz configurada. A padrão segue a Faber.
- Saudação, captura, transcrição, execução e resposta marcam o turno ocupado. Nesse intervalo a consulta não arma aviso e a reprodução do lembrete não começa.
- Ao voltar à espera, a fila é lida de novo. A frase antiga só segue se o mesmo job pendente continuar com o mesmo texto, o mesmo `fireAt` e a mesma recorrência. Cancelar ou alterar antes do aviso descarta essa frase.
- A reprodução termina antes do registro. Sucesso de um lembrete único grava entrega. Falha grava `erro=` e não grava entrega. No recorrente, um atraso com vários intervalos produz um aviso; o próximo `fireAt` continua sendo o instante da retomada mais o intervalo.
- O domínio do laço continua sendo o filtro da fila. Este recorte não instala serviço nem integração nova.

## Alternativas

- Falar o lembrete no instante do vencimento, por cima da resposta: a saudação, a resposta e o aviso se misturariam.
- Guardar a frase no momento em que o prazo vence e ignorar alteração posterior: o aviso antigo sobreviveria ao cancelamento.
- Recuperar cada ciclo perdido ao fim do turno: o atraso viraria uma sequência de falas.

## Consequências

Em 30/11/2026 Airton relatou que, no JBL, o lembrete esperou a resposta terminar e foi anunciado em seguida. Esse relato cobre a espera do turno. Não cobre cancelamento, alteração nem a reabertura depois que o processo para. Esses casos continuam só no teste automático. A ADR 0014 permanece a regra da fila e do atraso.
