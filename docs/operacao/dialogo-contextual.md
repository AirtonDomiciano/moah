# Diálogo contextual

O MOAH é assistente geral de Airton. Imex, Aluai e inglês são os primeiros registros do catálogo, não uma lista fixa. Um contexto novo entra com identificador, descrição, fonte de memória, capacidades e domínios permitidos. O prompt central não cita esses nomes e não ganha um condicional por contexto.

As etapas responder, esclarecer, recuperar, usar ferramenta e propor ação podem ocorrer em sequência. O modelo recebe o catálogo, sem o conteúdo da memória. O código lê cada fonte pedida cuja permissão inclui a sessão. Contextos diferentes podem ser combinados quando cada um está autorizado. Uma fonte recusada não apaga as demais e o conteúdo recusado não entra na resposta. Contexto desconhecido não é cadastrado. Ferramenta ausente não é criada. A confirmação segue o campo da ferramenta, não uma confirmação universal.

Pesquisa na internet continua indisponível.

Pesquisa na internet não está implementada. Fato atual, como estreia ou lançamento, recebe a limitação e nenhuma data inventada. A pergunta pública não leva histórico, US nem proposta da conversa anterior para o modelo. Dados de Imex ou Aluai só são lidos na sessão daquele domínio. O contexto de inglês ainda não tem memória ligada.

Implementação anterior, de 07/12/2026: o modelo configurado recebe o recorte do turno e devolve JSON. O runtime valida a decisão. Não há execução de ferramentas arbitrárias.

Atalho determinístico: pedidos exatos de relógio são respondidos pelo runtime antes da inferência. O atalho reconhece somente as formas cadastradas, com ou sem o nome MOAH. Ao mudar para esse assunto, propostas e esclarecimentos pendentes são descartados; a sessão continua aberta. Uma frase composta, como “Que horas são e me explica uma API?”, segue para a interpretação normal. O restante da conversa não foi movido para regex nem ganhou novo provedor.

Ferramentas já existentes: relógio, agenda hoje/amanhã, pendências, checkpoint, resumo por data, criação de lembrete e review Imex. Assunto fora dessa lista pode ser respondido pelo modelo. Este capítulo não adiciona pesquisa na internet nem a memória de inglês. Review proposto pelo modelo exige confirmação do pedido exato; o lembrete segue a política allow vigente, com parâmetros validados pelo executor. A pergunta de esclarecimento e sua resposta ficam no histórico. Recusas e mudanças de assunto substituem a proposta, sem executá-la.

Consulta de agenda na sessão guarda data e domínio já entendidos. “Hoje”, “amanhã” e “ontem” são resolvidos pelo relógio e pelo fuso configurados. Sem domínio dito pelo usuário, a pergunta pede só o domínio. “Da imex” completa o pedido se esse domínio for o da sessão; outro domínio é recusado pela política já existente e a sessão não muda. O modelo pode devolver a ferramenta `agenda` com `valor` em texto ou em objeto. O runtime lê só data e domínio desse objeto, resolve a data pelo relógio e aceita o domínio quando ele é o da sessão e a fala ainda não escolheu um dia. Um objeto não substitui a data já guardada nem troca a sessão. Se o pedido já está completo e o modelo pede de novo a agenda, a consulta roda outra vez. A fala do compromisso sai dos eventos devolvidos pela consulta. Agenda vazia, conta desconectada e falha de consulta continuam frases diferentes. Texto do modelo que afirma reunião ou horário, sem essa consulta, não é falado. Se esse texto vier com uma despedida, a sessão encerra pela despedida.

Respostas explicativas não disparam ferramentas. Resultado anterior é incluído no histórico; o modelo recebe instrução para não afirmar execução sem evidência. Essa instrução não garante precisão factual do modelo.

Ollama/servidor compatível já configurado é reutilizado, sem alterar modelo nem baixar pesos. O provedor simulator não ativa inferência real. Configurar llm.provider=openai-compatible, baseUrl e model conforme o servidor existente; usar somente o endpoint local desejado. GPU/offload dependem do servidor, não deste roteador. Não houve acesso à RTX nem ao microfone nesta implementação.

Validação por texto preservando sessão:

```bash
npm run build
npm run moah -- voz pedido --dominio imex --dialogo /tmp/moah-dialogo-teste.json --texto 'Me explica uma API'
npm run moah -- voz pedido --dominio imex --dialogo /tmp/moah-dialogo-teste.json --texto 'Dá um exemplo'
npm run moah -- voz uso --dominio imex
```

O arquivo de teste contém conversa: não versionar e excluir após o teste. A conversa geral da CLI sem --dialogo mantém o caminho anterior; esta camada é compartilhada pelos turnos de voz e texto com sessão.

Limites: não há benchmark do modelo real; consultas ao Yogurt continuam disponíveis pelo caminho determinístico, mas não foram incluídas no catálogo semântico inicial. Correções de lembretes existentes e outros comandos específicos mantêm seus parsers; não há garantia de cobertura geral. Sem modelo disponível os comandos reconhecidos continuam determinísticos e a sessão de voz segue. O perfil voz uso exige modelo validado antes de abrir a captura. Se houver falha durante o diálogo, a sessão preserva contexto e permite nova tentativa pelo próximo pedido. Precisão e latência reais precisam ser medidas na máquina de Airton.

## Encerramento e diagnóstico

O contrato agora admite end para despedidas contextuais, limpando a sessão após a resposta. O fluxo de review existente em da5f187 é preservado. Diagnóstico opcional: MOAH_DIALOGUE_DIAGNOSTICS=1 npm run moah -- voz uso --dominio imex. A saída stderr informa origem, decisão, provedor, modelo, duração, `consultaAgenda` (`sim` ou `nao`), `resultadoAgenda` e, quando houve lista, `quantidade`. Não imprime mensagens, títulos, links, endpoint, credenciais nem detalhes internos de erro. Falhas distinguem configuração, ausência do provedor, inferência e contrato inválido. Origem determinística com provedor nulo indica ausência de modelo ativo nessa chamada, não prova de GPU. Verificar a GPU no servidor local continua sendo validação externa.

## Conversa de voz e previsão

A montagem do contexto foi separada em `dialogue-context.ts`, com identidade, data/fuso, capacidades e evidência recente. Clima é uma capacidade própria de leitura pública, não pesquisa geral na web. Consulte o [contrato de produto](../produto/conversa-voz.md) e o [roteiro de teste](conversa-voz-teste.md).

Preparação do runtime, configuração e diagnóstico: [motor local de voz](modelo-local-voz.md).
