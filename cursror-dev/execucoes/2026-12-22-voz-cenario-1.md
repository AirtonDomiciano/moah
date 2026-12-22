# Voz — cenário 1: falha de interpretação sem despacho

Data: 22/12/2026. [Issue 22](https://github.com/AirtonDomiciano/moah/issues/22). Pedido explícito de Airton: corrigir somente o primeiro cenário e publicar na branch atual para teste no Debian. Base remota: `febe96f1d10c8edc2b47163ee624cec8bc019091`, branch `voice-ultron-for-moah`. A cópia isolada foi construída sobre `2a5b59d` com o `ideias.md` da base remota; o tree antes das mudanças foi conferido como `7f25e5b4aa0a40fc512a3b57ad3a2fa0df35922e`, idêntico à base. Nenhum trabalho local anterior foi publicado junto.

## Falha e causa confirmadas

Com provedor retornando texto fora do contrato e sem proposta pendente, “Revisa a US 29728” terminava em `runDeterministic` e chamava o executor simulado. O teste existente `nenhum envio após falha de interpretação, negação offline ou proposta de outro domínio` falhava: recebeu `status: ok` em vez de `unavailable`. A telemetria mostrava `decisao: review` junto de `categoria: contrato_invalido`.

O catch só retornava quando já havia proposta pendente. Sem proposta, uma falha de inferência ou contrato deixava o turno alcançar o parser offline, que reconhecia o pedido e despachava. Havia outro caminho semelhante após `DialogueContractError` durante a aplicação do plano.

## Correção

- Falha de interpretação retorna imediatamente a resposta de degradação existente e mantém a sessão aberta, sem fallback para execução ou fila.
- O mesmo vale para contrato rejeitado durante a aplicação do plano. O plano usa uma cópia do contexto para que transições de uma aplicação rejeitada não apaguem o assunto e as referências anteriores. Isso não é rollback de efeitos externos.
- Preserva proposta, assunto, US, tarefas e histórico úteis; registra a categoria de falha e o turno sem indicar envio.
- Não altera o limite de reparo do interpretador: uma resposta corrigida e validada ainda pode seguir as verificações existentes.
- Relógio exato e despedida permanecem antes da inferência e não precisam chamar o modelo.
- O caminho explicitamente sem provedor não foi redesenhado neste capítulo.

Arquivos de comportamento: `src/application/voice/voice-dialogue.ts` e `tests/voice-interpretation-failure.test.ts`.

## Evidência antes e depois

Node 22.24.0. Provedor, probe, executor e fila simulados; dados temporários sintéticos. Nenhuma chamada ao Cursor IMEX, Azure, Qwen ou microfone. As dependências já disponíveis foram reutilizadas em checkout isolado, sem alteração do lockfile. `NODE_USE_ENV_PROXY` foi removido do ambiente dos testes finais para não interferir nas fixtures HTTP locais.

| Verificação | Antes | Depois |
| --- | --- | --- |
| Regressão existente de despacho após interpretação inválida | Falhou | Passou |
| 12 novos casos | 2 passaram, 10 falharam | 12 passaram |
| Foco: novos casos + estabilização + diálogo contextual | — | 111/111 passaram |
| `npm run typecheck` | — | Passou |
| `npm test`: arquitetura | — | 3/3 passaram; sem exceções novas |
| `npm test`: comportamento, mesmo Node e ambiente | 299/306 passaram; 7 falhas | 312/318 passaram; 6 falhas |

Os novos casos cobrem texto inválido, JSON malformado, tipos incorretos, plano misto inválido, execução direta e enfileiramento, plano sem resultado utilizável, timeout, preservação de contexto/proposta, reparo válido e relógio/despedida após falha. Os contadores de executor e de `tasks.start` permanecem em zero nos casos inválidos. No caso reparado, o executor recebe exatamente uma chamada autorizada.

As seis falhas restantes foram observadas também na base: dois cenários de agenda (`objeto de agenda...` e `domínio interpretado fora da sessão...`), lembrete/turno, presença de fala, turno não suportado na ponte Python e socket do Yogurt. Não foram corrigidas nem classificadas todas como limitações ambientais. A sétima falha da base era a regressão de despacho corrigida neste capítulo. Não houve falha nova observada no conjunto final.

Comandos finais:

```bash
npm run typecheck
npm test
node --disable-warning=ExperimentalWarning --test dist/tests/voice-interpretation-failure.test.js dist/tests/voice-stabilization.test.js dist/tests/contextual-dialogue.test.js
```

Uma primeira execução com proxy HTTP herdado teve também falhas nas fixtures de CLI; a comparação base/depois acima usa o mesmo ambiente final sem `NODE_USE_ENV_PROXY`.

## Validação no Debian e próximos capítulos

Airton deve encerrar o laço ativo antes de atualizar e compilar. Após obter esta mudança na `voice-ultron-for-moah`, executar build e o arquivo de testes novo. Esse teste injeta respostas inválidas de forma sintética; uma conversa normal com o Qwen não garante reproduzir o contrato inválido. Depois validar relógio, despedida e recuperação do diálogo no JBL. Manter os diretórios privados de dados, voz e modelos já configurados; este capítulo não os migra.

Continuam fora do escopo: preflight antes da fila, ambiguidade do objetivo, confirmação com pedido adicional, referências de acompanhamento e aviso persistente de conclusão. Não usar este fechamento como aceite do processo completo de voz nem como validação corporativa.
