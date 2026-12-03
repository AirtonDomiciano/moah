# ADR 0019 — Consulta local das reuniões do Yogurt

- Data: 01/12/2026
- Estado: aceita para a consulta; gravação real ainda não feita
- Origem: pedido de Airton para consultar transcrições e notas locais do Yogurt

## Contexto

O MOAH já registra reunião relatada, pendência e checkpoint, e importa transcrição em arquivo. Isso não lê o áudio de uma call. O Yogurt grava microfone e áudio do computador, transcreve e resume na própria máquina, e oferece um MCP local.

## Decisão

A consulta usa o soquete Unix do Yogurt e só as ferramentas de leitura `list_meetings`, `search`, `get_meeting`, `get_transcript` e `get_settings`. O resumo falado é o Markdown que o Yogurt já gravou. A separação entre decisão, sugestão, ação, responsável e prazo é uma leitura local do texto, sem modelo remoto e sem a ferramenta `ask`.

O acesso nasce desligado. `moah yogurt habilitar` grava `yogurt` no `config.json` e não mexe em OAuth nem na agenda. Ação extraída continua proposta até um comando com domínio explícito. A mesma frase da mesma reunião não gera outra pendência.

`start_recording` e `stop_recording` existem no Yogurt, atrás da opção de alterações. O MOAH não as chama. A gravação continua manual.

## Alternativas

Enviar a transcrição ao provedor HTTP do MOAH foi rejeitado: o pedido pede processamento local. Chamar `ask` foi adiado: o resumo pronto já responde, e a leitura local não inventa decisão. Gravar pelo MCP foi adiado: exige a permissão de alterações e o aviso às pessoas na call continua na interface do Yogurt.

## Consequências

Sem o aplicativo aberto e sem o acesso em Settings → AI apps, a consulta falha com mensagem e não inventa reunião. “Hoje” segue o fuso do MOAH. O conteúdo não entra em log comum nem no Git. A prova com uma reunião falada no JBL continua pendente.

## Validação

`tests/yogurt.test.ts` usa transcrição sintética e um soquete MCP falso. Em 01/12/2026 o Yogurt não estava instalado nesta máquina. A suíte completa passou com 128 testes. Isso não é a reunião real.
