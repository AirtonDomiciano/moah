# Execução — lembrete coordenado com o turno de voz

- Data e fuso: 30/11/2026, America/Sao_Paulo
- Responsável/ferramenta: Cursor, neste capítulo
- Prompt: pedido de Airton nesta conversa, recorte de coordenação do lembrete com o turno de voz do MOAH-043
- Commit do prompt: ainda sem commit deste capítulo
- Execução anterior relacionada: [2026-11-30-001](2026-11-30-001-lembrete-persistencia.md), publicada em `624b5e1`
- Estado: concluída no teste automático. No JBL, Airton relatou a espera da resposta. Cancelamento e retomada seguem sem relato manual.
- Escopo solicitado: aviso vencido durante captura, transcrição, execução ou resposta espera o turno. Saudação, resposta e lembrete não se sobrepõem. A entrega só entra depois que a reprodução termina. Falha de reprodução não conta como entrega. Alteração ou cancelamento antes do anúncio descarta a frase antiga. A recorrência continua sem recuperar ciclos perdidos. Domínio e voz Faber permanecem. Sem serviço automático e sem integração nova.

## Ambiente sanitizado

Diretório temporário e relógio fixo em 30/11/2026 15:00 UTC, avançado só pelo teste. A reprodução é uma função que registra início e fim, sem alto-falante. Nenhum microfone, JBL ou lembrete real entrou no relatório.

## Resultado

O anúncio continua na espera da ativação, com o microfone fechado, pelo caminho que já lia a fila. Saudação, captura, transcrição, execução e resposta marcam o turno ocupado: a consulta não arma o aviso e a reprodução do lembrete não começa. Quando o turno volta à espera, a fila é lida outra vez. A frase guardada só segue se o mesmo job pendente mantiver texto, `fireAt` e recorrência. Cancelar ou mudar o texto antes da fala deixa a frase antiga de fora. A reprodução devolve o resultado antes do registro. Sucesso chama a entrega; `pw-play caiu` registra falha e não registra entrega. Um recorrente atrasado gera uma fala e um avanço, sem uma fala por intervalo perdido. O laço pessoal não anuncia job da Imex. A voz padrão do anúncio continua `faber`, pela `falar_seguro` já usada na saudação e na resposta.

## Arquivos e decisões

`scripts/voz/lembrete_sessao.py` passa a coordenar fase, nova leitura e reprodução. `scripts/voz/escutar.py` usa essa coordenação no lugar do anúncio direto. `scripts/voz/turno_pedido.py` informa a fase do turno. A decisão está na [ADR 0015](../../docs/arquitetura/decisoes/0015-lembrete-no-turno.md). A fila e o atraso continuam na [ADR 0014](../../docs/arquitetura/decisoes/0014-lembrete-persistente.md).

## Validação

Teste automático, sem JBL:

- `npm run typecheck` passou.
- `npm test` passou: 108 testes, 0 falhas. O teste novo é `tests/reminder-turn.test.ts`, que executa `scripts/voz/lembrete_sessao.py` no Python do runtime de voz.
- O autoteste imprimiu `ok`. Não abriu microfone nem alto-falante.

Prova manual no JBL, relatada por Airton em 30/11/2026: o lembrete aguardou a resposta terminar e foi anunciado corretamente. O relato não inclui cancelamento, alteração nem retomada depois de reiniciar. Esses três continuam sem evidência manual.

## Roteiro para o JBL

O domínio do `voz uso` tem de ser o domínio do lembrete. Airton já relatou a espera da resposta. O restante deste roteiro continua sem relato. Sem `--dominio`, é `pessoal`. A voz do laço já é a Faber.

Durante uma interação:

```bash
npm run moah -- voz uso
```

Chame o MOAH e peça um lembrete para daqui a um minuto. Espere a confirmação acabar. Perto do fim desse minuto, chame de novo e pergunte as horas. O prazo vence enquanto o MOAH saúda, ouve ou responde. A hora termina por inteiro; só então sai o aviso. No console, o resultado do lembrete aparece depois da resposta. Se a linha for `erro=`, a entrega não aconteceu.

Depois de reiniciar:

Peça um lembrete para daqui a dois minutos, encerre com Ctrl+C e abra outro `npm run moah -- voz uso` antes do prazo. Sem chamar o nome, o aviso sai uma vez na espera. Para o atraso, encerre, deixe o prazo passar com o processo parado e reabra: um aviso. Num “a cada”, os ciclos perdidos não saem em sequência; o próximo conta dessa reabertura.

Guarde `entregue` ou `erro=`. Se o texto do lembrete for privado, ele fica de fora do relatório.

## Limitações e próximo passo

Com o processo parado ou o computador desligado, nada é falado. Serviço permanente e integrações novas continuam fora. O aceite no headset depende do relato acima.

## Referência da implementação

Publicada em `c411dea`. A base era `624b5e1`.
