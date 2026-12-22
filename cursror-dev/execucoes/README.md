# Histórico de execução dos prompts

Esta pasta preserva relatórios sanitizados de execução. Preparar um prompt não significa executá-lo.

| Relatório | Prompt | Estado |
| --- | --- | --- |
| [2026-12-22-voz-resposta-direta](2026-12-22-voz-resposta-direta.md) | Pedido explícito de Airton, issue 24 | Resposta curta e explicação sem ferramentas; 8 testes novos e 140 focados aprovados; Qwen/JBL pendentes |
| [2026-12-22-voz-cenario-2](2026-12-22-voz-cenario-2.md) | Pedido explícito de Airton, issue 23 | Preflight antes da fila; 21 testes novos e 132 focados aprovados; prova real pendente |
| [2026-12-22-voz-cenario-1](2026-12-22-voz-cenario-1.md) | Pedido explícito de Airton, issue 22 | Fallback após falha de interpretação bloqueado; 111 testes focados aprovados; prova no Qwen/JBL pendente |
| [2026-10-28-001-prompt-00](2026-10-28-001-prompt-00.md) | 00, versão 1.0 | Concluída no recorte da CLI |
| [2026-10-29-001-prompt-11](2026-10-29-001-prompt-11.md) | 11, versão 1.0 | Concluída com simulador; modelo real pendente |
| [2026-10-29-002-prompt-12](2026-10-29-002-prompt-12.md) | 12, versão 1.0 | Parcial; download aguardando autorização |
| [2026-11-01-001-prompt-13](2026-11-01-001-prompt-13.md) | 13, versão 1.0 | Concluída no critério automático; modelo real pendente |
| [2026-11-02-001-prompt-14](2026-11-02-001-prompt-14.md) | 14, versão 1.0 | Política testada; modelo real ainda bloqueado |
| [2026-11-02-002-revisao-93607f8](2026-11-02-002-revisao-93607f8.md) | 14, revisão de 93607f8 | Correção local validada; sem commit |
| [2026-11-02-003-prompt-15](2026-11-02-003-prompt-15.md) | 15, versão 1.0 | Recorte local testado; modelo e agenda reais bloqueados |
| [2026-11-03-001-prompt-16](2026-11-03-001-prompt-16.md) | 16, versão 1.0 | Laço de voz testado com fixture; nome falado pendente |
| [2026-11-03-002-voz-hardware](2026-11-03-002-voz-hardware.md) | 16, continuação | Headset medido; detector de MOAH ainda ausente |
| [2026-11-03-003-voz-pran](2026-11-03-003-voz-pran.md) | 08 consultado; 16 continuado | Treino local feito; aceite falado pendente |
| [2026-11-03-004-voz-correcao](2026-11-03-004-voz-correcao.md) | continuação de 16 | Diagnóstico e correção medidos; 1 de 3 tomadas reais; aceite pendente |
| [2026-11-03-005-voz-tomadas](2026-11-03-005-voz-tomadas.md) | continuação de 16 | Oito WAV preservados; música reservada em 0; saudação em 8 de 9 |
| [2026-11-03-006-voz-coleta](2026-11-03-006-voz-coleta.md) | continuação de 16 | Experimental mantido; sessões separadas; aguardando Airton |
| [2026-11-03-007-sessao-01](2026-11-03-007-sessao-01.md) | continuação de 16 | Sessão 01 conferida; sessão 02 ainda não gravada |
| [2026-11-03-008-validacao-acustica](2026-11-03-008-validacao-acustica.md) | continuação de 16 | Validação acústica das sessões 01 a 03; sem treino |
| [2026-11-08-001-voz-candidato](2026-11-08-001-voz-candidato.md) | continuação de 16 / MOAH-037 | Candidato ONNX nas sessões 01–03; experimental mantido; 04 fechada |
| [2026-11-08-002-voz-diagnostico-candidato](2026-11-08-002-voz-diagnostico-candidato.md) | continuação de 16 / MOAH-037 | Falsos do candidato: janela intermediária; Torch≈ONNX; sem promoção |
| [2026-11-08-003-voz-candidato-janelas](2026-11-08-003-voz-candidato-janelas.md) | continuação de 16 / MOAH-037 | Janelas da escuta; falsos de fala 48→7 @0,95; experimental mantido |
| [2026-11-22-001-voz-fluxo](2026-11-22-001-voz-fluxo.md) | continuação de 16 | Diagnóstico da ativação e pedido “que horas são?”; palavra falada pendente |
| [2026-11-23-002-verificador-diagnostico](2026-11-23-002-verificador-diagnostico.md) | continuação de 16 | Verificador 6/8 e 7/8 na sessão 03; sem promoção |
| [2026-11-23-003-presenca-fala](2026-11-23-003-presenca-fala.md) | continuação de 16 | Presença de fala antes da confirmação; verificador segue não validado |
| [2026-11-23-004-turno-pedido](2026-11-23-004-turno-pedido.md) | continuação de 16 | Cauda não arma silêncio por pico; sem fala não há STT |
| [2026-11-23-005-fechamento-jbl](2026-11-23-005-fechamento-jbl.md) | continuação de 16 | Relato JBL em modo teste; MOAH-040 em aberto; sem promover o verificador |
| [2026-11-25-001-verificador-calibracao](2026-11-25-001-verificador-calibracao.md) | continuação de 16 | Recalibração 25/11: ainda 7/8; tomada 08 em 0,12; sem promoção |
| [2026-11-25-002-sessao-05](2026-11-25-002-sessao-05.md) | continuação de 16 | Sessão 05 no envelope; treino 01/02/05 preparado; negativos ausentes; fragmento da 04 preservado |
| [2026-11-25-003-candidato-05](2026-11-25-003-candidato-05.md) | continuação de 16 | Candidato 05 isolado 8/8; pipeline 7/8; parecidas pioram; sem promoção |
| [2026-11-25-004-uso-diario](2026-11-25-004-uso-diario.md) | continuação de 16 | Comando `voz uso`; console curto; sem promover o verificador |
| [2026-11-25-005-voz-falada](2026-11-25-005-voz-falada.md) | continuação de 16 | Comparação espeak, Faber e Cadu; laço permanece no espeak |
| [2026-11-25-006-voz-faber](2026-11-25-006-voz-faber.md) | continuação de 16 | Airton escolheu a Faber como voz do laço |
| [2026-11-25-007-voz-faber-config](2026-11-25-007-voz-faber-config.md) | continuação de 16 | Faber gravada em config.json; espeak se o Piper falhar |
| [2026-11-25-008-lembrete-voz](2026-11-25-008-lembrete-voz.md) | continuação de 16 | Lembrete vencido anunciado só com voz uso aberto |
| [2026-11-25-009-alterar-lembrete](2026-11-25-009-alterar-lembrete.md) | continuação de 16 | Alterar pendente atualiza o mesmo job |
| [2026-11-25-010-lembrete-recorrente](2026-11-25-010-lembrete-recorrente.md) | continuação de 16 | Recorrência no mesmo job, um aviso por ciclo |
| [2026-11-25-011-agenda-google](2026-11-25-011-agenda-google.md) | continuação de 16 | Leitura da agenda Google por voz, OAuth local |
| [2026-11-27-001-conta-google-imex](2026-11-27-001-conta-google-imex.md) | capítulo de identificação da conta Imex | Vínculo do endereço ao domínio imex; token antigo preservado |
| [2026-11-27-002-agenda-imex](2026-11-27-002-agenda-imex.md) | consulta da agenda Imex | Texto e voz no domínio imex; validação real pendente |
| [2026-11-30-001-lembrete-persistencia](2026-11-30-001-lembrete-persistencia.md) | retomada dos lembretes do MOAH-043 | Fila sobrevive ao processo; atraso sem acumular ciclos; publicada em `624b5e1`; JBL em aberto |
| [2026-11-30-002-lembrete-turno](2026-11-30-002-lembrete-turno.md) | coordenação do lembrete com o turno de voz | Aviso espera o turno; publicada em `c411dea`; JBL ouviu a espera da resposta; cancelamento e retomada sem relato |
| [2026-11-30-003-pendencias-checkpoint-voz](2026-11-30-003-pendencias-checkpoint-voz.md) | capítulo 3 do MOAH-043 | Voz lê pendências e checkpoint no domínio imex; JBL em aberto |
| [2026-11-30-004-resumo-rotina-imex](2026-11-30-004-resumo-rotina-imex.md) | Prompt 08 do MOAH-043 | “Como está meu dia?” reúne agenda, pendências e checkpoint; JBL em aberto |
| [2026-11-30-005-agenda-proativa-imex](2026-11-30-005-agenda-proativa-imex.md) | capítulo 6 do MOAH-043 | Avisos de reuniões próximas no laço Imex; JBL em aberto |
| [2026-12-01-001-yogurt](2026-12-01-001-yogurt.md) | MOAH-044 | Consulta local ao Yogurt por CLI e voz; soquete sintético; aplicativo ausente |
| [2026-12-01-002-avisos-reuniao](2026-12-01-002-avisos-reuniao.md) | capítulo 7 do MOAH-043 | Avisos em segundo plano, voz e extensão do Meet; agenda real sem prova |
| [2026-12-03-001-review-us-imex-leitura](2026-12-03-001-review-us-imex-leitura.md) | MOAH-019, leitura | Skill de review conferida sem nova publicação; ponte com o runtime ainda não executada |
| [2026-12-03-002-review-delegacao](2026-12-03-002-review-delegacao.md) | MOAH-019, delegação | Transporte simulado na CLI; conferência real do Cursor Agent sem enviar review |
| [2026-12-03-003-entrada-padrao](2026-12-03-003-entrada-padrao.md) | MOAH-045 | Entrada padrão do PipeWire na simulação; JBL e webcam sem prova nova |
| [2026-12-04-001-conversa-continua](2026-12-04-001-conversa-continua.md) | MOAH-046 | Sessão de voz contínua no teste automático; microfone sem prova |
| [2026-12-07-001-interpretacao-da-fala](2026-12-07-001-interpretacao-da-fala.md) | MOAH-047 | Fala incerta vira proposta; review só depois da confirmação |
| [2026-12-12-001-observabilidade-grafana](2026-12-12-001-observabilidade-grafana.md) | pedido de 12/12 | Stack local medida; sem microfone e sem GPU no Docker |

Para cada execução, criar YYYY-MM-DD-NNN-prompt-ID.md usando MODELO.md. Incluir prompt/versão e commit de origem, escopo, ambiente, resultado e comandos realmente executados. Repetições recebem relatório novo vinculado ao anterior.

Prompt usado → relatório de execução → ADRs relevantes → commit da implementação formam a trilha de trabalho. Se não houver commit, indicar pendente. Não inventar resultados ou copiar dados privados. Falha e execução parcial são estados válidos e devem ter próximo passo.

Manter o texto original do prompt referenciado. Mudanças futuras incrementam versão e explicam o motivo; o commit de origem permite reconstruir a versão executada.
