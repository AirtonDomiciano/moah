# ADR 0014 — Lembrete local persistente

- Data: 30/11/2026
- Estado: aceita no teste automático; anúncio no JBL em aberto
- Origem: pedido de Airton para a retomada dos lembretes do MOAH-043, reusando a fila e o agendador já existentes

## Contexto

O lembrete local já era uma linha `lembrete_local` em `jobs`. A fala dizia que ele valia só na sessão. A memória do processo não é a fonte do prazo: a fila é. O anúncio continua no laço `voz uso`, que lê essa fila. A agenda sintética da ADR 0011 é outra fonte.

## Decisão

- Criar, alterar, cancelar e a recorrência gravam na mesma linha da fila, com o domínio no payload. Encerrar o processo não apaga esse registro.
- A fala só ocorre com `voz uso` aberto no domínio do lembrete. Outro domínio não anuncia nem altera essa linha. Com o computador desligado não há aviso.
- Regra de atraso: ao reabrir, cada pendente com `fireAt` no passado entra no anúncio uma vez, o mais antigo primeiro. O lembrete único fica `concluida` só se a reprodução termina. O recorrente não emite um aviso por intervalo perdido: a fala cobre o atraso corrente e o próximo `fireAt` é o instante da retomada mais o intervalo.
- `servico processar` não reserva nem conclui `lembrete_local`. Esse worker não fala. A entrega continua em `moah voz lembrete`.

## Alternativas

- Manter o aviso “vale só nesta sessão”: a frase negava a fila que já persistia.
- Recuperar cada ciclo perdido do recorrente: a reabertura dispararia vários anúncios antigos do mesmo lembrete.
- Marcar o vencido como entregue no worker da fila: o registro diria que houve fala sem reprodução.

## Consequências

A frase falada descreve a fila e o limite do computador desligado. O JBL ainda não provou o anúncio. Esta ADR não instala serviço e não cria integração. A coordenação do aviso com o turno está na [ADR 0015](0015-lembrete-no-turno.md).
