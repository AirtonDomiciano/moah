# Diálogo contextual

Implementação de 07/12/2026. O modelo configurado na CLI recebe os últimos 12 turnos, domínio e proposta pendente. Produz JSON validado: resposta, esclarecimento ou pedido de capacidade. O runtime converte capacidades conhecidas em pedidos para os executores existentes. Não há execução de ferramentas arbitrárias.

Capacidades iniciais: relógio, agenda hoje/amanhã, pendências, checkpoint, resumo por data, criação de lembrete e review Imex. Outros pedidos recebem explicação ou esclarecimento; este capítulo não adiciona novas integrações. Review e lembrete propostos pelo modelo exigem confirmação do pedido exato. A pergunta de esclarecimento e sua resposta ficam no histórico. Recusas e mudanças de assunto substituem a proposta, sem executá-la.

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

Limites: não há benchmark do modelo real; consultas ao Yogurt continuam disponíveis pelo caminho determinístico, mas não foram incluídas no catálogo semântico inicial. Correções de lembretes existentes e outros comandos específicos mantêm seus parsers; não há garantia de cobertura geral. Sem modelo disponível os comandos reconhecidos continuam determinísticos; solicitações não reconhecidas pedem reformulação. Precisão e latência reais precisam ser medidas na máquina de Airton.

## Encerramento e diagnóstico

O contrato agora admite end para despedidas contextuais, limpando a sessão após a resposta. O fluxo de review existente em da5f187 é preservado. Diagnóstico opcional: MOAH_DIALOGUE_DIAGNOSTICS=1 npm run moah -- voz uso --dominio imex. A saída stderr informa origem, decisão, provedor, modelo e duração; não imprime mensagens, endpoint, credenciais nem detalhes internos de erro. Falhas aparecem como falha_inferencia_ou_contrato. Origem determinística com provedor nulo indica ausência de modelo ativo nessa chamada, não prova de GPU. Verificar a GPU no servidor local continua sendo validação externa.
