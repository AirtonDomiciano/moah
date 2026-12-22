# Voz — cenário 2: disponibilidade antes da fila

Data: 22/12/2026. [Issue 23](https://github.com/AirtonDomiciano/moah/issues/23). Origem: pedido explícito de Airton para implementar o cenário 2 na mesma branch, depois de confirmar 12/12 testes do cenário 1 no Debian. Base remota: `65dcc86f55b901b8f83793b910ab3b1ee6f02c3a`, branch `voice-ultron-for-moah`. Checkout isolado com árvore inicial conferida como `c0314648336c31c299e458e71b3930019762bbd5`, idêntica à base publicada. Sem migração de dados privados, autenticação ou mudança de configuração.

## Causa e reprodução

A consulta de capacidade executava `preflight`. O caminho assíncrono em `dispatchAnalyses` chamava `tasks.start` sem essa verificação. Isso criava arquivo de tarefa e iniciava worker mesmo com bloqueio já conhecido; a fala anunciava espera pelo resultado. Só o worker fazia a checagem e registrava falha sem envio. A fila é de uma tentativa e não espera pela recuperação da integração.

Os testes novos reproduziram o problema com probe, provedor e executor simulados e armazenamento temporário real: na base, 19 dos 21 casos falharam. Antes de corrigir, ausência de autenticação/workspace não impedia o enfileiramento e a fala de capacidade não explicava a causa específica.

## Alteração

- A capacidade e o caminho de criação de tarefa usam `reviewAvailability`, que reusa `preflight`; só mensagens fixas produzidas pelo preflight entram na fala.
- Antes de `tasks.start`, cada alvo novo é verificado. Bloqueio ou exceção no probe impede criar tarefa, iniciar worker e registrar chave de envio para esse alvo. O pedido recebe causa observável ou mensagem genérica de falha na verificação, sem expor a exceção.
- Duplicatas e restrição de domínio continuam sendo tratadas antes dessa checagem. Proposta sem confirmação não inicia fila.
- O worker não mudou: mantém o próprio preflight e o claim de execução única. A verificação no diálogo não garante disponibilidade futura nem substitui autorização ou validação de resultado.
- Fala de tarefa aguardando com `enviado: false`: “entrou na fila local. O envio ao Cursor ainda não foi confirmado.” Somente evidência de envio permite falar em envio.
- Consulta de tarefa que falhou antes do envio pode informar autenticação/indisponibilidade a partir do status registrado; não lê exceções ou relatório bruto para a fala.
- A falta de disponibilidade não grava uma tarefa para retentar mais tarde. Um novo pedido explícito pode ser tratado após recuperação, pelo fluxo de autorização já existente.

O caminho síncrono já verifica preflight em `delegateReview` e permanece com essa proteção. A alteração de comportamento concentra-se em `src/application/actions/dialogue-delegation.ts`; `analysis-tasks.ts` e `review-delegation.ts` não foram alterados.

## Validação

Node 22.24.0. Dependências existentes e lockfile preservados. Ambiente de teste sem `NODE_USE_ENV_PROXY`, igual à comparação de base. Somente fixtures e dados temporários, sem Cursor/Azure, Qwen, GPU ou microfone reais.

| Verificação | Base | Correção |
| --- | --- | --- |
| Novos casos de disponibilidade | 2/21 aprovados; 19 falhas | 21/21 aprovados |
| Foco: disponibilidade + cenário 1 + estabilização + diálogo contextual | — | 132/132 aprovados |
| `npm run typecheck` | — | Passou |
| Build e arquitetura de `npm test` | — | Passaram; 3 testes arquiteturais, sem exceções novas |
| Suíte completa | 312/318 aprovados; 6 falhas | 333/339 aprovados; mesmas 6 falhas |

As seis falhas já presentes são dois casos de agenda, lembrete/turno, presença de fala, turno não suportado na ponte Python e socket do Yogurt. Não foram corrigidas nem consideradas todas ambientais nesta rodada. Nenhuma falha nova foi observada.

Cobertura dos 21 casos:

- capacidade → números → confirmação com autenticação ausente/não confirmada, workspace não configurado/inexistente, comando, MCP ou skill ausentes;
- pedido direto com os quatro objetivos e caminho offline explícito;
- probe que lança exceção privada, falta de executor e domínio Aluai;
- disponibilidade perdida após consulta de capacidade ou durante um lote, preservando o alvo já aceito;
- novo pedido explícito depois de recuperar disponibilidade;
- fila sem evidência de envio e perda de autenticação antes do worker: `falha`, `enviado: false`, executor com zero chamadas;
- worker pronto conclui uma vez; consultar/repetir o pedido não duplica;
- recusa de proposta sem probe ou tarefa.

Os testes verificam zero chamadas a `tasks.start`, zero lançamento de worker, ausência do diretório de análises e ausência de referências/chaves novas nos casos bloqueados. A perda de disponibilidade depois do enfileiramento continua sendo representada por uma tarefa real em falha, sem reenvio.

Comandos:

```bash
npm run typecheck
npm test
node --disable-warning=ExperimentalWarning --test dist/tests/voice-delegation-readiness.test.js dist/tests/voice-interpretation-failure.test.js dist/tests/voice-stabilization.test.js dist/tests/contextual-dialogue.test.js
```

## Prova de Airton e limites

Encerrar o laço antes de atualizar/compilar. No Debian, rodar build e `node --test dist/tests/voice-delegation-readiness.test.js`; o esperado é 21 aprovados. O teste simula indisponibilidade sem alterar a autenticação real nem enviar análise corporativa.

No diálogo, perguntar pela capacidade deve informar o impedimento observado quando houver. Não é necessário desconectar uma conta para provocar falha. Se o executor estiver pronto, um pedido real autorizado pode seguir o fluxo normal; os testes automatizados são a prova controlada do bloqueio.

A consulta de disponibilidade acrescenta inspeção antes de cada novo alvo da fila; medir a latência no ambiente real permanece pendente. Não há retentativa automática, aviso espontâneo de conclusão ou reparo de autenticação/workspace. Objetivo ambíguo, confirmação com complemento, continuidade geral e acompanhamento são capítulos posteriores. Esta rodada não conclui a voz.
