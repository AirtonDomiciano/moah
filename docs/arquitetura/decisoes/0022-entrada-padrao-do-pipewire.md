# ADR 0022 — Entrada padrão do PipeWire

- Data: 03/12/2026
- Estado: aceita na simulação; prova no Debian com JBL e webcam ainda não feita
- Origem: pedido de Airton para o uso diário deixar de depender do JBL

## Contexto

O laço gravava o id numérico do microfone no começo do comando. Esse id muda quando o PipeWire recria o nó. A omissão de `--microfone` escolhia o JBL Quantum 360, mesmo quando a entrada padrão do Debian era outra. A saída já tinha regra própria em `voz.saida`.

## Decisão

Sem `--microfone`, a captura segue `default.audio.source`. O alvo do `pw-record` é `node.name`. O id numérico não entra na configuração nem no comando de captura. Nós `*.monitor` não são microfone.

A escuta relê o grafo, acompanha a troca da padrão e a queda do dispositivo. Sem entrada, o processo espera e retoma. `--microfone jbl` e `--microfone camera` continuam nos mesmos nomes de antes e, se faltarem, esperam sem usar a outra entrada. Só uma captura fica aberta. Na troca, buffer e detector são limpos e o candidato ou o pedido incompleto é descartado. A saudação e a resposta seguem com o microfone fechado. A fala continua em `voz.saida` ou no sink padrão. Modelos e limiares ficam como estão.

`moah voz hardware` continua a prova nomeada, separada desta simulação.

## Alternativas

Fixar o JBL no uso diário foi o comportamento anterior e exige o headset mesmo quando a entrada padrão já é a desejada. Guardar o id do `wpctl` quebra na reconexão. Seguir um monitor da saída reabriria a própria fala do MOAH durante a escuta.

## Consequências

`moah voz uso` sem flag passa a ouvir a entrada padrão, que nesta máquina pode ser o JBL se ele estiver marcado no desktop. A prova antiga de 23/11 não cobre esta troca. A simulação não substitui ouvir o nome no headset.

## Validação

`scripts/voz/test_entrada_pipewire.py` usa inventários sintéticos. Não abre microfone. A prova manual fica em `npm run moah -- voz uso` e em `moah voz hardware --habilitar sim --microfone jbl` e `--microfone camera`.
