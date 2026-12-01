# ADR 0016 — Consulta falada de pendências e checkpoint

- Data: 30/11/2026
- Estado: aceita no teste automático; consulta no JBL em aberto
- Origem: pedido de Airton para o capítulo 3 do MOAH-043, chamado nesta conversa de Prompt 07
- Relacionada: [ADR 0005](0005-conversa-texto-e-provedor.md)

## Contexto

A CLI já lista pendências e o último checkpoint, com isolamento por domínio. A voz já falava o checkpoint do domínio `pessoal`. A frase de pendências chegava à ferramenta e a fala vazia, assim como o projeto ambíguo, não saía no alto-falante. A lista usada para reconhecer o projeto reunia nomes de todos os domínios.

## Decisão

- `moah voz pedido` continua nas ferramentas `consultar_pendencias` e `consultar_checkpoint`. O domínio é o da sessão. A voz não registra, não conclui e não cria ação.
- Com registros, a fala diz as descrições das pendências, ou o texto do checkpoint e o próximo passo. Sem registro, a fala diz que não há pendência ou checkpoint.
- O projeto citado na frase filtra a mesma consulta. Os nomes comparados são só os daquele domínio. Um único nome segue. Dois ou mais nomes compatíveis pedem qual consultar e a consulta não escolhe um deles.
- Não há integração nova. A gravação continua na CLI.

## Alternativas

- Escolher o primeiro projeto quando a frase couber em mais de um: a voz responderia o registro errado.
- Comparar projetos de todos os domínios: um nome da Imex poderia revelar ou selecionar um projeto pessoal.
- Falar o identificador interno da pendência: a resposta falada misturaria dado de controle com o texto.

## Consequências

O teste automático usa registros sintéticos e um segundo processo no mesmo diretório para a leitura depois do encerramento. O JBL ainda precisa ouvir as quatro respostas no domínio `imex`. A pergunta que mistura pendência, resumo e checkpoint continua recusada.
