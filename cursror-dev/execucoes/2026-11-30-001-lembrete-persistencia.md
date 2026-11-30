# Execução — persistência e retomada dos lembretes

- Data e fuso: 30/11/2026, America/Sao_Paulo
- Responsável/ferramenta: Cursor, neste capítulo
- Prompt: pedido de Airton nesta conversa, recorte de persistência e retomada dos lembretes do MOAH-043
- Commit do prompt: `624b5e1`
- Execução anterior relacionada: [2026-11-25-010](2026-11-25-010-lembrete-recorrente.md)
- Estado: concluída no teste automático; o JBL fica para Airton
- Escopo solicitado: criação, alteração, cancelamento e recorrência sobrevivem ao encerramento e à reabertura, no mesmo domínio. Atraso sem acumular avisos antigos de um recorrente. Sem coordenação de áudio, serviço automático ou integração nova.

## Ambiente sanitizado

Diretório temporário de teste. Relógio fixo em 30/11/2026 15:00 UTC nos casos de prazo. Nenhum microfone, alto-falante ou lembrete real entrou no relatório.

## Resultado

O lembrete local continua na fila `jobs`, tipo `lembrete_local`, com o domínio no payload. A memória do processo não é a fonte do prazo. Encerrar o processo e abrir outro no mesmo diretório de dados mantém criação, alteração e cancelamento.

A fala deixa de dizer que vale só nesta sessão. O aviso único é: “Aviso: fica gravado e é falado com o MOAH aberto. Com o computador desligado, não há aviso.” O recorrente diz que repete com o MOAH aberto, um aviso por vez, sem recuperar atraso, e que o computador desligado não avisa.

Regra de atraso: ao reabrir, o pendente com `fireAt` no passado aparece uma vez, o mais antigo primeiro, só no próprio domínio. O único fica `concluida` quando a reprodução termina. Doze intervalos perdidos de um recorrente de 30 segundos não geram doze falas: a retomada marca o próximo `fireAt` como o instante da reabertura mais o intervalo. `servico processar` não reserva nem conclui esse tipo.

## Arquivos e decisões

A fila e `continueRecurringReminder` foram reutilizados. A decisão está na [ADR 0014](../../docs/arquitetura/decisoes/0014-lembrete-persistente.md). A agenda sintética da ADR 0011 permanece outra fonte.

## Validação

Teste automático, sem JBL:

- `npm run typecheck` passou.
- `npm test` passou: 107 testes, 0 falhas. Inclui `tests/reminder-persist.test.ts`.
- O autoteste de `scripts/voz/lembrete_sessao.py` imprimiu `ok`. O `python3` deste shell não tem `numpy`, então o módulo foi carregado com um substituto vazio desse nome. O autoteste não chama `numpy`. Isso não abre o microfone.

Prova manual no JBL: não executada nesta rodada.

## Limitações e próximo passo

O anúncio audível continua dependendo de `voz uso` aberto no domínio do lembrete. Com o processo parado ou o computador desligado, nada é falado. Airton pode criar um lembrete, encerrar o MOAH, reabrir antes do prazo e ouvir a entrega; repetir alteração, cancelamento e um “a cada” depois do vencimento. O relatório do JBL guarda só `entregue` ou `erro=`, sem o texto se ele for privado.

Coordenação de áudio, serviço permanente e novas integrações ficaram fora deste recorte. A coordenação com o turno está em [2026-11-30-002](2026-11-30-002-lembrete-turno.md).

## Referência da implementação

`624b5e1` — `fix(lembretes): garante persistencia e retomada apos reinicio`. A base desse commit é `5ae429a`.
