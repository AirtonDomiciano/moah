# Voz — resposta direta e explicação gradual

22/12/2026. [Issue 24](https://github.com/AirtonDomiciano/moah/issues/24), base remota `a92908ac23125c2fa5a895dbcd77615b2f987b1f`, branch `voice-ultron-for-moah`. Pedido de Airton após validar o cenário 2: responder diretamente; se ele ficar com dúvida sem dizer onde, perguntar em qual parte, depois explicar o ponto escolhido. A fala anterior listava todos os impedimentos de workspace, autenticação, MCP e skill. O refinamento de apresentação substitui essa lista na fala inicial, preservando-a para consulta e contexto.

## Alterações

- `dialogue-delegation.ts`: bloqueio de preflight passa a ter fala curta e detalhes separados. Detalhes fixos e verificados continuam em `terminal` e no histórico temporário; exceção bruta do probe continua privada. Não muda preflight, fila, worker ou autorização.
- `dialogue-intents.ts`: acrescenta categorias para dúvida sobre a resposta sem parte indicada e explicação/exemplo da resposta anterior. A primeira pergunta a parte; a segunda usa a resposta contextual. Não há regex para frases individuais.
- `dialogue-interpreter.ts`: inclui a última resposta limitada no contexto da classificação. No caminho semântico de explicação, só aceita resposta ou esclarecimento, em uma etapa. A marca interna `somenteExplicacao` é produzida pelo interpretador, não aceita como campo novo do JSON do modelo.
- `voice-dialogue.ts`: explicação preserva proposta e contexto e não passa pelo roteamento de ferramentas/agenda nem pela delegação. Explicar não confirma uma ação. Dados verificados anteriores não são apresentados como nova inspeção.
- `dialogue-context.ts`: orienta fala direta, conclusão primeiro, explicação somente do ponto indicado e exemplo no mesmo assunto. A brevidade do texto gerado é uma orientação de prompt, não um limite mecânico de palavras.

Exemplo de fala inicial determinística: “Ainda não consigo encaminhar análises ao Cursor IMEX. A integração precisa de ajustes.” Depois de uma dúvida classificada sem parte indicada: “Em qual parte você ficou com dúvida?”. O ponto escolhido recebe histórico e detalhes para ser explicado pelo modelo. Sem resposta anterior, a pergunta é pelo assunto. O runtime não inventa uma causa nem resolve a configuração por esse fluxo.

## Validação

Node 22.24.0. Provedor, probe e executor simulados; dados temporários; nenhum Cursor IMEX/Azure ou microfone real. Sem mudança de lockfile. Ambiente final sem `NODE_USE_ENV_PROXY`, igual à base do cenário 2.

| Verificação | Resultado |
| --- | --- |
| Testes novos em `voice-brief-explanation.test.ts` | 8/8 |
| Novos + disponibilidade + interpretação inválida + estabilização + diálogo contextual | 140/140 |
| `npm run typecheck` | Passou |
| `npm test`: arquitetura e build | Passaram; 3 testes arquiteturais, sem novas exceções |
| `npm test`: comportamento | 341/347; mesmas 6 falhas da base (333/339) |

As seis falhas são dois cenários de agenda, lembrete/turno, presença de fala, turno não suportado na ponte Python e socket Yogurt. Não foram corrigidas nesta rodada. Nos testes do cenário 2, asserções sobre o motivo técnico foram movidas de `speak` para `terminal`, conforme a nova preferência de Airton; as asserções de zero fila/envio e verificação do worker permanecem.

Os 8 casos verificam separação entre fala curta e detalhes, transmissão de contexto ao responder uma dúvida específica, pergunta por parte/assunto, exemplo com contexto de API, preservação de proposta e bloqueio de etapas de ferramenta/delegação produzidas durante uma explicação. A classificação e as frases explicativas são simuladas: os testes comprovam o contrato, contexto e roteamento dada a intenção, não a precisão do Qwen em reconhecer falas inéditas. A fala curta do preflight e a pergunta por parte são determinísticas nos caminhos testados.

```bash
npm run typecheck
npm test
node --disable-warning=ExperimentalWarning --test dist/tests/voice-brief-explanation.test.js dist/tests/voice-delegation-readiness.test.js dist/tests/voice-interpretation-failure.test.js dist/tests/voice-stabilization.test.js dist/tests/contextual-dialogue.test.js
```

## Prova real pendente

Após encerrar o laço, atualizar e compilar, executar `node --test dist/tests/voice-brief-explanation.test.js` (8 aprovados) e repetir no Qwen/JBL: capacidade de review → “Não entendi” → “Na parte do workspace”; em outra conversa, API → “Pode dar um exemplo?”. Conferir a intenção aceita caso retorne um catálogo de capacidades ou ignore a parte escolhida. Não tratar o teste simulado como prova de naturalidade nem prometer que a classificação real já está corrigida.

Não inclui notificações persistentes, reparo de ambiente, objetivo ambíguo de análise, confirmação com complemento ou todos os casos de continuidade. O processo completo de voz permanece aberto.
