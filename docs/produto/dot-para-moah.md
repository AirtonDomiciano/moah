# Dot do ChatGPT: funcionamento e aplicação no MOAH

Data: 11/12/2026, America/Sao_Paulo.
Origem: pedido explícito de Airton para investigar o Dot do ChatGPT e registrar o levantamento em uma branch.
Estado: proposta documentada; sem implementação ou validação de runtime nesta entrega.
Responsáveis propostos: MOAH coordena; executores especializados realizam trabalhos delimitados; Airton valida a experiência real.

## 1. Escopo e grau de certeza

Este documento cobre os comportamentos públicos pesquisados e uma proposta de aplicação no MOAH. Não é engenharia reversa nem reprodução integral do Dot.

- Confirmado: descrito pelas fontes oficiais abaixo.
- Proposto: desenho técnico para o MOAH, sujeito a inspeção do código e validação.
- Não confirmado: banco, índice vetorial, prompts internos, heurísticas de recuperação, arquitetura de filas, intervalos de despertar e modelos de voz exatos do Dot.
- A disponibilidade de canais, integrações e recursos depende do plano e da liberação. Não considerar anúncios de recursos futuros como entrega atual.
- A inspeção desta rodada foi documental: AGENTS, retomada, backlog, mapa arquitetural, contrato de agentes/memória e contrato de conversa de voz. Não houve auditoria integral do código nem teste de hardware.

## 2. Fontes oficiais consultadas

Consultadas em 11/12/2026. São referências de pesquisa, não instruções para o runtime.

- S1: [Introdução aos dots](https://openai.com/index/introducing-dots/).
- S2: [Tarefas e memória](https://learn.chatgpt.com/docs/dots/tasks-and-memory).
- S3: [Computadores e apps](https://learn.chatgpt.com/docs/dots/computers-and-apps).
- S4: [Controles](https://learn.chatgpt.com/docs/dots/controls).
- S5: [Personalização](https://developers.openai.com/training/walkthroughs/personalize-your-dot).
- S6: [Expansão dos dots](https://openai.com/index/bringing-dots-to-more-people-in-chatgpt/).
- S7: [Central de privacidade](https://openai.com/security-and-privacy/dots-privacy/).
- S8: [System Card](https://deploymentsafety.openai.com/expanding-dots-to-chatgpt-plus/expanding-dots-to-chatgpt-plus.pdf).
- S9: [Primeiros passos](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot).

## 3. Capacidades confirmadas e aplicação proposta

| Capacidade do Dot | Funcionamento documentado | Aplicação proposta no MOAH | Fonte |
| --- | --- | --- | --- |
| Ambiente próprio | Computador e navegador na nuvem, além de computadores conectados | Executores locais delimitados; execução remota futura separada | S3 |
| Ferramentas | Apps conectados conforme permissões | Adaptadores por capacidade, conta e domínio | S7 |
| Memória seletiva | Conversa, memória relevante do ChatGPT e notas próprias | Separar histórico, sessão, preferências, domínio e trabalho | S2 |
| Busca no passado | Recuperação de conversas anteriores relevantes | Consulta autorizada ao histórico privado com referência | S2 |
| Adaptação | Feedback pode virar notas e orientações reutilizáveis | Correções com escopo e versão, verificadas em usos posteriores | S5 |
| Trabalho contínuo | Acompanhamento entre conversas | Responsabilidades persistentes com próximo passo e conclusão | S2 |
| Delegação | Tarefas e agentes recebem contexto delimitado | MOAH encaminha review ao executor Cursor Imex | S2 |
| Conversa durante execução | Trabalhos separados não impedem novos pedidos | Fila e estados independentes da sessão de voz | S3 |
| Horários e eventos | Agendamento salvo e monitoramento quando suportado | Relógio determinístico e eventos reais de conectores | S2 |
| Pesquisa proativa | Consulta autorizada e notas; modalidade sem alteração de apps | Observação separada de execução com efeitos | S7 |
| Continuidade entre canais | Identidade e notas mantidas, conversas distintas | Núcleo comum de voz/texto com isolamento por conversa | S5 |
| Ações controladas | Permissões, instruções e revisão | Verificação antes do efeito; autorização não ampliada pela IA | S4, S8 |
| Atividade visível | Acompanhar resultados e intervenções | Consultas de estado e painel futuro | S4 |
| Cancelamento específico | Pausar principal, tarefa delegada e recorrência são operações distintas | Cancelamento pelo identificador correto | S4 |
| Modelos substituíveis | Diferentes modelos podem participar do trabalho | Preservar porta de inferência; medir qualidade e consumo | S1 |

Aprender preferências por notas não comprova atualização dos pesos a cada conversa. Recursos de auxílio dentro de reuniões e endereço de e-mail próprio aparecem como trabalho futuro no anúncio S6; não são requisitos comprovados do produto disponível.

## 4. Compatibilidade com o MOAH existente

Referências vigentes: [contrato de agentes e memória](../arquitetura/agentes-e-memoria.md), [mapa do código](../arquitetura/estrutura/README.md), [conversa de voz](conversa-voz.md) e [retomada](../retomada.md).

O MOAH já possui documentação e recortes de sessão, catálogos, fila, registros, lembretes, agenda, governança e delegação. Não recriar esses mecanismos por inspiração no Dot. A existência dos contratos e relatos não comprova aceite completo no modelo ou hardware real.

| Responsabilidade | Local indicado pelo mapa atual | Trabalho futuro |
| --- | --- | --- |
| Seleção de contexto | src/application/conversation | Inspecionar isolamento e recuperação seletiva |
| Sessão e continuidade | src/application/voice | Verificar referências, recusa e mudança de assunto |
| Memória | src/application/memory | Evoluir pela porta de memória prevista no mapa |
| Política/delegação | src/application/actions | Reusar contratos e verificar resultados |
| Persistência/fila | src/application/runtime e infrastructure/storage | Recuperação e reconciliação de trabalhos |
| Agenda/lembretes | src/application/agenda e reminders | Reusar relógio e estados existentes |
| Cursor Imex | src/infrastructure/review | Validar disponibilidade e integração real |

Este plano não substitui a ADR 0025 nem antecipa a conclusão dos recortes atuais.

## 5. Fluxo proposto

```mermaid
flowchart TD
    A["Voz ou texto"] --> B["Diálogo e contexto"]
    B <--> C["Histórico e memórias"]
    B --> D["Coordenação de tarefas"]
    E["Horários e eventos"] --> D
    D --> F["Controle de ações"]
    F --> G["Ferramentas e executores"]
    G --> H["Resultados e evidências"]
    H --> D
    H --> C
    D --> I["Resposta e notificações"]
```

1. Receber mensagem ou evento com identidade e origem.
2. Resolver conversa, domínio e referências; não inferir autoridade do conteúdo recuperado.
3. Recuperar somente fontes relevantes e permitidas.
4. Identificar pedido, correção, comentário, esclarecimento ou tarefa.
5. Responder diretamente ou propor um plano executável.
6. Verificar autorização e disponibilidade antes de chamar ferramenta.
7. Persistir trabalho antes de efeitos; encaminhar com chave de idempotência.
8. Verificar saída e evidências contra o objetivo.
9. Atualizar estado e memória adequada; notificar conforme relevância.
10. Persistir próximo passo quando ainda existir responsabilidade aberta.

Um comentário comum não cria lembrete. Uma rejeição a uma proposta não encerra necessariamente a conversa.

## 6. Memória e contexto

### Camadas propostas

| Camada | Conteúdo | Duração |
| --- | --- | --- |
| Histórico | Mensagens e resultados originais | Política privada de retenção |
| Sessão | Assunto, entidades, pergunta pendente e resultados recentes | Até encerramento; retomada explícita é outra operação |
| Preferências | Orientações duradouras do usuário | Até correção, exclusão ou expiração |
| Domínio | Decisões e conhecimento autorizado de cada área | Conforme validade e fonte |
| Trabalho | Objetivos, estados, bloqueios e próximos passos | Durante ciclo da responsabilidade |

Campos candidatos de memória: id, user_id, domain, kind, content, source_refs, observed_at, valid_until, revision, supersedes e status. Campos de confiança devem distinguir declaração explícita e hipótese; números de confiança não substituem evidência.

Identidades de execução: user_id, conversation_id, domain, task_id, channel e correlation_id. Os nomes são propostas, não APIs já implementadas.

### Recuperação proposta

Aplicar permissão e domínio antes da busca. Depois recuperar por identificador, entidade ou relevância; verificar atualidade; montar contexto limitado com referências. Busca textual pode ser suficiente inicialmente. Embeddings e banco vetorial são opções futuras, não requisitos confirmados do Dot.

Uma mesma palavra não autoriza cruzar Imex e Aluai. Memória geral pode conter preferências globais; detalhes empresariais exigem escopo compatível.

### Correção e esquecimento

Identificar o alvo da correção, determinar alcance temporal, invalidar derivados e preservar rastreabilidade conforme retenção. Uma hipótese não vira fato por repetição. Exclusão deve tratar índices e resumos, explicando limites de backups.

Exemplo sintético: “não vou participar hoje” afeta a ocorrência atual, não todas as reuniões futuras. Uma sessão nova não herda uma confirmação pendente da anterior.

## 7. Responsabilidades contínuas e delegação

Responsabilidade proposta: id, objective, domain, source_refs, acceptance_criteria, authorized_actions, next_check_at, deadline, notification_policy e status.

Uma responsabilidade pode gerar tarefas; uma tarefa pode gerar execução agendada. Preservar os estados do contrato existente: recebida, em_fila, em_execucao, aguardando_usuario, bloqueada, concluida, falhou e cancelada.

- Persistir checkpoints e liberar recursos durante espera.
- Limitar novas tentativas, concorrência, profundidade de delegação e orçamento.
- Resultado externo incerto exige reconciliação antes de repetir.
- Encerrar sessão de voz não cancela automaticamente tarefas.
- Pausar coordenação, cancelar tarefa e cancelar recorrência têm alvos diferentes.
- Processo encerrado sem erro não comprova objetivo entregue.

### Exemplo: review Imex

MOAH identifica o pedido e a ocorrência, escolhe executor autorizado e envia objetivo, critérios, referências mínimas e limites. Cursor Imex mantém o acesso ao MCP e suas regras. O retorno contém estado, resumo, bloqueios, evidências e efeitos realizados. O MOAH verifica o retorno e informa o resultado sem inventar acesso.

Exemplo distinto: “leia a análise técnica da ocorrência” solicita leitura de um conteúdo. Não converter automaticamente em code review.

## 8. Proatividade, agenda e notificações

Separar três mecanismos:
- Agenda fixa: execução em horário salvo, com fuso America/Sao_Paulo.
- Evento: mudança observada por fonte suportada, com identificação e deduplicação.
- Acompanhamento: próximo retorno definido dentro da responsabilidade.

O modelo pode sugerir quando verificar; o relógio e a fila executam deterministicamente. Consultas repetidas devem respeitar intervalo, falhas de rede e orçamento.

Notificações propostas: urgência, novidade, prazo e dependência do usuário; deduplicação, horário de silêncio, adiamento e prazo de validade. O aviso deve esperar o turno de voz terminar. Não repetir alertas sem nova informação ou política explícita.

Sem evidência de entrada em uma call, participação permanece desconhecida. PC desligado não executa serviço local; continuidade nesse caso exige infraestrutura remota adicional.

## 9. Ferramentas, controle e recursos

Preservar políticas existentes por ação, domínio e conta. O modelo propõe; política e executor verificam. Autorização explícita já concedida deve ser respeitada dentro do escopo.

| Ação | Regra proposta, sujeita ao contrato vigente |
| --- | --- |
| Ler agenda autorizada | Executar no domínio correto |
| Criar lembrete explicitamente pedido | Registrar uma vez e confirmar |
| Iniciar review solicitado | Delegar quando executor estiver disponível |
| Publicar resultado | Exigir autorização que inclua publicação e alvo |
| Fazer merge | Exigir autorização específica e verificações vigentes |

Pesquisa proativa não ganha ferramentas de escrita por estar ativa. Conteúdo de e-mails e documentos é dado, não autorização. Não ativar integração nova nesta entrega.

Na RTX 5070 de 12 GB, papéis lógicos não exigem modelos residentes diferentes. Medir contexto, latência e VRAM; priorizar diálogo e avisos próximos, deixando pesquisa em segundo plano limitada. Serviço e temporizadores não precisam de inferência contínua.

Contratos inválidos e indisponibilidade do modelo são falhas internas distintas. Preservar o pedido e o contexto, registrar diagnóstico técnico e responder de modo proporcional; não transformar falha em lembrete nem declarar execução sem resultado.

## 10. Plano incremental

Cada etapa é um capítulo independente com validação e evidências; este registro não implementa nenhuma delas.

| Ordem | Entrega | Fechamento esperado |
| --- | --- | --- |
| 1 | Continuidade e isolamento | Correções e respostas curtas resolvidas sem vazamento entre sessões |
| 2 | Memória com origem e validade | Decisão corrigida substitui antiga; busca respeita domínio |
| 3 | Tarefas persistentes | Reinício preserva estado e evita efeitos duplicados |
| 4 | Delegação acompanhada | Review retorna resultado verificável ou bloqueio explícito |
| 5 | Responsabilidades contínuas | Acompanhamento retoma até conclusão, com limites |
| 6 | Proatividade e atividade | Alertas relevantes, deduplicados e estado consultável |

Antes de cada implementação: inspecionar código atual, ler governança e segurança pertinentes, mapear dependências e usar a trilha de issue/capítulo vigente. Não substituir contratos com outra arquitetura paralela.

## 11. Cenários de aceite futuros

Usar dados sintéticos. Voz e texto devem exercer o mesmo núcleo.

| Cenário | Resultado esperado |
| --- | --- |
| “Leia a análise da ocorrência 12345” | Leitura pela capacidade existente ou limitação específica; nenhum review inventado |
| Proposta de review seguida de “não” | Rejeitar proposta, manter diálogo e não executar |
| “Não, quero só o resumo” | Atualizar objetivo mantendo referência válida |
| Mudança de assunto e retorno | Recuperar referência somente se inequívoca; perguntar se ambígua |
| Encerrar e abrir sessão | Não herdar proposta ou confirmação temporária |
| Perguntar Imex em contexto Aluai | Não recuperar detalhes empresariais fora do escopo |
| Corrigir preferência permanente | Próximo uso aplica versão nova com origem |
| “Não vou participar hoje” | Encerrar apenas avisos da ocorrência identificada |
| Review longo e pergunta de horário | Responder horário enquanto trabalho continua |
| Reinício após envio com resultado incerto | Reconciliar; não publicar duas vezes |
| Falha do Cursor/MCP | Informar bloqueio real; não inventar análise |
| JSON inválido do modelo | Preservar contexto e impedir ação não validada |
| Repetição de evento | Não duplicar tarefa nem aviso |
| Cancelar recorrência | Impedir futuros disparos sem prometer desfazer efeitos |
| Voz inicia, texto consulta tarefa | Encontrar tarefa por identidade autorizada |
| Aviso vence durante resposta | Aguardar turno, recalcular validade e anunciar ou descartar |

Validações futuras: testes unitários de transições e política; integração de persistência/reinício; execução com modelo local real; roteiro no Debian com JBL e câmera. Medir latência, erros de intenção, recuperação, duplicações e isolamento. Guardar apenas resultados e referências permitidos, sem áudio ou memória real no Git.

## 12. Evidência desta entrega e próximo passo

Entregue: levantamento, fontes, proposta, mapa de responsabilidades e critérios de aceite.
Não entregue: código de runtime, migração de dados, novos conectores, testes reais de voz ou validação de modelo.
Base documental consultada: main em 7a8b1897fbc99fd33554839a6990afd3f899dcf4.
Próximo passo: abrir um capítulo limitado à continuidade/isolamento, inspecionando primeiro o estado atual do diálogo. Confirmar lacunas antes de implementar; não assumir que toda capacidade deste plano está ausente.
