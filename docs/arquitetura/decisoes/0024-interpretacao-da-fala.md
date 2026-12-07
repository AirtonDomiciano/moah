# ADR 0024 — Interpretação da fala incerta

- Data: 07/12/2026
- Estado: aceita no teste automático; prova no microfone ainda não feita
- Origem: pedido de Airton para entender transcrição imperfeita sem tratar uma frase errada como comando novo

## Contexto

A sessão contínua já guarda turnos, US e review encaminhado. O pedido explícito, como “faz o code review da US 32265”, segue para o mesmo `delegateReview` da CLI. Uma transcrição como “Fisqua de review da US32265” não é esse pedido: o número e a palavra review aparecem, e o verbo não.

## Decisão

O código reconhece o pedido explícito e executa. Se a fala cita uma US ou se parece com review, mas não está explícita, o provedor já configurado propõe um JSON com intenção, US e confiança. Sem provedor externo, essa proposta sai do simulador. O código descarta intenção fora de `review_us`, número que não está na fala nem na US apontada pela sessão, e texto fora do JSON.

Proposta válida e incerta não executa. A fala é só a pergunta: “Airton, você quer que eu faça o code review da US 32265?”. A proposta fica no contexto temporário da sessão. “Sim”, “isso” e “pode fazer” confirmam e usam o encaminhamento existente. “Não, é a 32266” troca o número e encaminha. “Não” responde “Tudo bem.” e não chama o executor. “Talvez” pergunta de novo. “Que horas são?” abandona a proposta e responde o relógio.

Fala sem review e sem ação sustentada não ganha uma intenção. “Fisqua da US 32265” pergunta o que Airton quer com essa US.

## Alternativas

Incluir “Fisqua de review” numa lista de comandos cobriria o exemplo e falharia na variação seguinte. Confiar na confiança do modelo para executar pularia a confirmação de uma palavra transcrita errado. Pedir confirmação também do pedido explícito repetiria uma autorização que a frase já deu.

## Consequências

O simulador só propõe. Quem valida e quem chama o review continuam sendo o código e o executor já existentes. Fora de `imex`, a confirmação chega ao mesmo bloqueio de domínio de antes. O headset ainda não provou essa pergunta.
