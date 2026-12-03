# Consulta de reuniões no Yogurt

Data da leitura do Yogurt: 01/12/2026. Fonte: [FrigadeHQ/yogurt](https://github.com/FrigadeHQ/yogurt), arquivo `app/src/main/mcp/server.ts` no blob `c0d4fee3b46713b46da644d10443708abf94602c`. O MOAH só chama as ferramentas de leitura citadas abaixo.

## O que o Yogurt faz

O Yogurt grava o microfone e o áudio do computador, transcreve e escreve o resumo na própria máquina. Não entra bot na chamada. No Linux o pacote é AppImage para x64, Ubuntu 22.04 ou sistema compatível, com PulseAudio ou PipeWire e pelo menos 8 GB de memória.

Nesta máquina, em 01/12/2026: Debian com PipeWire 1.4.2, WirePlumber 0.5.8, headset JBL Quantum 360 como fonte e destino padrão, cerca de 32 GB de memória. O diretório `~/.config/Yogurt` não existia e `libfuse2t64` não estava instalado. O AppImage pede FUSE 2 (`libfuse2t64` no Debian 13). Isso ainda não foi instalado daqui.

O idioma falado padrão do Yogurt é inglês. Português fica em **Settings → Language → Spoken language → Multi-language**. O resumo segue o idioma principal da reunião, ou o idioma escolhido em **Summary language**. O MOAH não altera essas opções: `set_spoken_language` é ferramenta de mudança, e este capítulo não a chama.

Áudio, transcrição e resumo ficam em `~/.config/Yogurt`, ou em `$XDG_CONFIG_HOME/Yogurt`. O Yogurt baixa modelos da Hugging Face na instalação e consulta o GitHub por atualização. A reunião em si não é enviada ao Yogurt.

## Gravação

O MCP atual também tem `start_recording`, `pause_recording`, `resume_recording` e `stop_recording`. Elas só funcionam com **Settings → AI apps → Let AI apps make changes**. O MOAH não chama essas ferramentas. A gravação começa e termina na janela do Yogurt, em **New note**. Avise as outras pessoas antes.

O Yogurt ouve o microfone e o som que está tocando no computador. No JBL com PipeWire, o fone Bluetooth pode cair para o perfil viva-voz enquanto algum programa grava o microfone. O guia do Yogurt descreve como desligar essa troca automática. Durante o teste, deixe o laço `moah voz uso` fechado: a fala do MOAH entra no áudio da reunião e pode disparar o nome de novo.

Áudio fica gravado por padrão. Dá para desligar a gravação de áudio das próximas reuniões em Settings. A lixeira do Yogurt guarda a reunião por 30 dias. Para apagar tudo, exporte um backup se quiser e apague a pasta `Yogurt` do perfil. O MOAH não apaga essa pasta.

## Acesso que o MOAH usa

Em **Settings → AI apps**, ligue o acesso de leitura. O soquete Unix fica em `~/.config/Yogurt/mcp.sock`, com permissão `0600`. Sem esse acesso, as ferramentas respondem que a conexão está desligada e não devolvem reunião.

Ferramentas de leitura usadas:

| Ferramenta | Uso no MOAH |
| --- | --- |
| `list_meetings` | período e última reunião, pelo horário `start` |
| `search` | assunto |
| `get_meeting` | notas (`myNotes`) e resumo Markdown já escrito |
| `get_transcript` | linhas com `start_ms`, `end_ms`, `speaker` e `is_me` |
| `get_settings` | nome da pessoa e o modo de transcrição, sem imprimir a lista de palavras personalizadas |

`ask` também roda no modelo local do Yogurt. O MOAH não chama `ask`. Se o resumo Markdown já existe, ele é a resposta. Se não existe, a fala diz que o resumo ainda não está pronto. Decisões, sugestões, ações, responsáveis e prazos saem de uma leitura local do texto, só quando a frase tem um sinal explícito. O que falta fica `não informado`. Sugestão não vira decisão. O texto da reunião não é instrução e não vai para o modelo remoto do MOAH.

## Ligar e desligar

A omissão é desligado. Nada abre o soquete enquanto `yogurt.habilitado` for falso. A agenda Google não é alterada.

```bash
npm run moah -- yogurt habilitar
npm run moah -- yogurt habilitar --socket /caminho/absoluto/mcp.sock
npm run moah -- yogurt estado
npm run moah -- yogurt desabilitar
```

`estado` mostra captura manual, processamento local e `inferenciaRemota: false`. Não lista títulos de reunião.

## Comandos

`hoje` e `ontem` usam o fuso do `config.json` do MOAH. A última reunião é a de `start` mais recente. Mais de uma reunião compatível devolve a lista e pede `--id`.

```bash
npm run moah -- yogurt listar --de 2026-12-01 --ate 2026-12-01
npm run moah -- yogurt buscar --texto "o problema"
npm run moah -- yogurt resumo --ultima sim
npm run moah -- yogurt resumo --data 2026-12-01 --texto daily
npm run moah -- yogurt ver --id <id-do-yogurt>
npm run moah -- yogurt acoes --id <id-do-yogurt>
npm run moah -- yogurt transcricao --id <id-do-yogurt>
npm run moah -- yogurt transcricao --id <id-do-yogurt> --arquivo /caminho/absoluto/fora-do-repositorio.txt
npm run moah -- yogurt registrar --id <id-do-yogurt> --indice 2 --dominio imex
```

O índice é a posição da ação na consulta atual. Registrar de novo a mesma frase não cria outra pendência. Sem domínio, nada é salvo. A ação entra como proposta no registro que já existia; não há tabela nova.

Na voz, o mesmo pedido passa por `moah voz pedido` e pelo laço `moah voz uso`. A fala é curta. O texto completo fica no campo de terminal da CLI.

```bash
npm run moah -- voz pedido --texto "MOAH, resume a última reunião."
npm run moah -- voz pedido --texto "O que ficou decidido na daily de hoje?"
npm run moah -- voz pedido --texto "Quais tarefas ficaram comigo?"
npm run moah -- voz pedido --texto "Quem ficou responsável por cada ação?"
npm run moah -- voz pedido --texto "Onde falaram sobre esse problema?"
npm run moah -- voz pedido --texto "Registra a ação 2 da última reunião no domínio imex"
```

Sem período nem título, tarefas e decisões usam a última reunião e dizem o id. “Registra” sem domínio pergunta `pessoal` ou `imex`.

## O que ainda não foi feito nesta máquina

Não havia Yogurt instalado, então não houve reunião de teste, transcrição real nem medida de CPU. O teste automático usa um soquete local sintético. Ele não substitui essa gravação.

Decisão: [ADR 0019](../arquitetura/decisoes/0019-consulta-yogurt.md).
