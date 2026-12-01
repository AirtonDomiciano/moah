# ADR 0017 — Resumo falado do dia

- Data: 30/11/2026
- Estado: aceita no teste automático; consulta no JBL em aberto
- Origem: pedido de Airton para o Prompt 08 do MOAH-043, o resumo da rotina Imex
- Relacionada: [ADR 0016](0016-consulta-falada-de-rotina.md)

## Contexto

A voz já lia a agenda de um dia, as pendências e o último checkpoint, cada um num pedido separado. “Como está meu dia?” caía no resumo de registro, que exige data `AAAA-MM-DD`. A pergunta que mistura pendência, resumo e checkpoint continuava recusada. Não havia uma frase que reunisse as três fontes do dia.

## Decisão

- A frase “como está meu dia?” no domínio da sessão consulta a agenda de hoje, as pendências e o último checkpoint. A consulta reutiliza os caminhos já existentes. Não há ferramenta nova, integração nova nem modelo novo.
- A fala cita só o que cada fonte devolveu. A agenda entra com horário e título, ou com a frase de agenda vazia. As pendências entram com as descrições. O checkpoint entra com o texto, o próximo passo e o nome do projeto, quando houver projeto.
- A fala não escolhe prioridade, não registra decisão e não trata evento da agenda como participação.
- Se a agenda falha ou está desconectada, a fala diz que ela ficou indisponível e segue com os registros locais. Ausência de registro e falha de consulta têm frases diferentes.
- O domínio continua o da sessão. Um nome de outro domínio na frase não lê o domínio atual. A voz do laço permanece a já configurada, a Faber. Não há saudação automática de início do dia.
- A pergunta que mistura pendência, resumo e checkpoint continua recusada. O comando `resumo` com data explícita permanece outra consulta.

## Alternativas

- Responder qualquer mistura das três fontes: “pendências e onde paramos” passaria a escolher um recorte que a voz hoje se recusa a adivinhar.
- Usar `consultar_resumo`: a resposta incluiria decisões e atividades do registro, e continuaria pedindo uma data explícita.
- Pedir a um modelo para ordenar o dia: a fala inventaria prioridade que nenhuma fonte devolveu.

## Consequências

O teste automático usa registros sintéticos e HTTP simulado. O JBL ainda precisa ouvir a frase no domínio `imex`. A ADR 0016 permanece a regra da consulta separada de pendência e de checkpoint.
