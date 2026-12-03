# Avisos de reunião da Imex

O acompanhamento lê a agenda Google da Imex e fala sem esperar o nome MOAH. A resposta continua no laço de voz. Encerrar os avisos não cancela o evento, não recusa o convite e não desliga o MOAH.

A entrega da fala, a confirmação do aviso e a participação são estados diferentes. “Já vou entrar” só adia. “Já entrei” registra a entrada. Sem sinal seguro, a participação fica desconhecida. Falha de detecção não significa ausência.

## Comandos

```bash
npm run moah -- reuniao acompanhar
npm run moah -- reuniao acompanhar --uma sim
npm run moah -- reuniao servico instalar
npm run moah -- voz uso --dominio imex
npm run moah -- voz pedido --dominio imex --texto "já entrei"
```

`reuniao servico instalar` grava `~/.config/systemd/user/moah-reunioes.service` e não inicia o serviço. A saída de áudio é o sink padrão do PipeWire. `voz.saida` pode guardar um trecho do nome, nunca o id numérico.

Com o acompanhamento de pé, o laço `voz uso` não repete o mesmo aviso. Se o acompanhamento está parado, o laço Imex volta a falar a fila.

## Frases

- “MOAH, não vou participar hoje”
- “MOAH, já vou entrar”
- “MOAH, me lembra daqui a 12 minutos”
- “MOAH, já entrei”
- “MOAH, encerra os avisos dessa reunião”

Se houver duas reuniões ao mesmo tempo e a frase não trouxer o título, o MOAH pede qual é.

## Participação no Meet

A API do Meet não lista, para um convidado, a entrada dele na chamada. A extensão em `extensao/meet-participacao` observa a página e envia só o código e o estado: preparação, aguardando, chamada ou saída. Só `chamada` encerra os avisos, e só se o código for o do evento. Aba aberta, histórico e microfone em uso não contam.

```bash
npm run moah -- reuniao detector instalar --extensao <id de 32 letras>
```

O id aparece em `chrome://extensions` depois de carregar a pasta da extensão. Sem esse passo, a participação segue desconhecida e a voz continua valendo.

## Configuração

`agenda.avisos` aceita `habilitado`, `antecedenciasMinutos` (omissão 10 e 2), `atrasoMinutos` (5), `repetirMinutos` (5), `limiteRepeticoes` (3) e `janelaMinutos` (45). O fuso é o `timezone` do `config.json`.

Sem `moah conta google conectar --dominio imex`, a consulta não chama a API e o diagnóstico é `sem_conta`. Token, cache e ocorrências ficam em `$MOAH_DATA_DIR`, fora do Git.

Decisão: [ADR 0020](../arquitetura/decisoes/0020-participacao-na-reuniao.md).
