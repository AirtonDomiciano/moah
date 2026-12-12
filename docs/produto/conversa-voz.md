# Conversa de voz do MOAH

Pedido de Airton em 07/12/2026: iniciar uma conversa ao chamar MOAH e continuar falando como no chat de voz. Contextos especializados ampliam o assistente geral; não restringem os assuntos da conversa.

## Contrato de experiência

| Situação | Comportamento |
| --- | --- |
| Chamada reconhecida | Saudação curta; a sessão começa. A saudação inicial é programada, sem inferência adicional. |
| Pergunta ou comentário | Resposta curta, natural, em português, considerando as falas anteriores. |
| Pedido exato do relógio | Resposta determinística local, sem chamada ao modelo; frases compostas continuam no fluxo de interpretação. |
| Continuação sem nome | A mesma sessão preserva o histórico e os resultados consultados. |
| Ambiguidade relevante | Uma pergunta específica, preservando o que já foi entendido. |
| Consulta externa | Executor consulta a fonte antes de o MOAH afirmar o resultado. |
| Agenda entre turnos | “Hoje” vira a data civil do relógio e do fuso. Se o domínio não foi dito, a pergunta pede só o domínio. A resposta seguinte completa o mesmo pedido. Data e domínio que o modelo devolve num objeto passam pela mesma validação. Um dia corrigido, como “amanhã”, troca a data. Compromisso e horário só são falados se a consulta de agenda os devolveu. |
| Mudança de assunto | Continua na sessão; não exige chamar MOAH novamente. |
| Agradecimento com continuação | Mantém a conversa, por exemplo “Obrigado, mas explica outra coisa”. |
| Despedida contextual | Responde brevemente, limpa o contexto temporário e volta a aguardar o nome. |
| Inatividade | Volta à espera sem insistência falada. |
| Erro de consulta | Explica a falha; não inventa resultado ou sucesso. |
| Falha na resposta do modelo | Fala breve, sem menu de comandos nem diagnóstico técnico. Contrato inválido não é anunciado como falha de conexão. O detalhe permanece no log. |

Exemplo de aceite: chamar MOAH, perguntar se vai chover, informar a cidade se necessário, comentar que pretende correr, fazer mais uma pergunta e encerrar com “Beleza MOAH, obrigado!”. O texto das respostas não é fixo. Previsão não garante tempo seco nem condições seguras para correr.

## Responsabilidades do contexto

| Camada | Arquivo | Responsabilidade |
| --- | --- | --- |
| Identidade e montagem | `src/application/conversation/dialogue-context.ts` | Tom, contrato JSON, data/fuso, catálogo e evidência recente enviada ao modelo. |
| Sessão | `src/application/voice/voice-dialogue.ts` | Histórico limitado, esclarecimentos, propostas, resultado e encerramento. |
| Fontes e permissões | `src/application/conversation/context-catalog.ts` | Contextos disponíveis, capacidades e domínio permitido. |
| Previsão | `src/application/agenda/weather-dialogue.ts` | Cidade, geocodificação, previsão e validade da evidência. |
| Transporte de voz | `scripts/voz/turno_pedido.py` | Saudação, captura, STT, chamada da CLI e TTS. |

Memória durável e dados especializados continuam separados do contexto temporário. A previsão fica no arquivo privado da sessão; não entra na memória permanente. Uma sessão nova não herda propostas nem histórico da sessão encerrada. Saída de modelo não concede permissão para ferramentas.

## Limites atuais

- Conversa natural depende do provedor real configurado; os testes com respostas simuladas verificam a passagem de contexto e as decisões do runtime, não a qualidade do modelo.
- Clima usa leitura pública da Open-Meteo, para hoje e amanhã. Envia cidade à geocodificação e coordenadas à previsão; histórico e dados corporativos não são enviados a esse serviço. Pesquisa geral na web continua indisponível.
- A previsão recente vale por 15 minutos; a resposta identifica o dia consultado. Não há previsão por horário nem alertas de tempestade neste capítulo.
- Encerramentos explícitos como “Agora não. Obrigado”, “Não preciso mais”, “É só isso”, “Não preciso de mais nada” e “Por hoje é só” são resolvidos antes do modelo, mesmo com esclarecimento ou proposta pendente. Agradecimento com outro pedido continua. Despedidas mais livres dependem da interpretação contextual do modelo.
- Interrupção durante o TTS, reconhecimento de quem fala e aceite acústico em produção continuam pendentes. O microfone fecha durante a síntese; não é áudio simultâneo como um sistema de voz em tempo real.
- A origem da indisponibilidade do servidor e das transcrições estranhas no Debian ainda precisa de diagnóstico naquela máquina. Uma correção no contexto não comprova restauração desse serviço.

Roteiro operacional: [conversa de voz](../operacao/conversa-voz-teste.md).

## Pré-requisito do motor

O perfil de uso diário só abre a escuta após uma chamada pelo modelo real atender ao contrato de diálogo. A ausência confirmada de runtime no Debian precisa ser resolvida com a [preparação local](../operacao/modelo-local-voz.md); perguntas de esclarecimento livres dependem desse motor. Falhas durante uma sessão preservam o contexto e não fingem que uma pergunta compreensível ficou ambígua.
