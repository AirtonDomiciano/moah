# Analisar se uma US está completa

Pedido de Airton em 11/12/2026. Recorte: auditoria de aceite somente leitura, reutilizando o transporte de análise do Cursor IMEX. Não é code review nem aprovação automática.

## Uso

O diálogo com modelo pode encaminhar a análise ao executor IMEX a partir da sessão pessoal ou IMEX. O modo local sem provedor mantém a restrição de completude à sessão IMEX. Exemplos de pedidos seguem abaixo.

- “Analisa essa US 12345 se está completa.”
- “Verifica se essa US está completa” seguido do link com `workitem=12345` na mesma mensagem.
- “Analisa essa US se está completa.” → MOAH pergunta o número → “12345”.
- “Analisa novamente.” solicita uma nova execução para a última US de completude. Com o modelo, confirme o pedido de repetição.

Sem número explícito no primeiro pedido, pergunta. Não adivinha pela memória de outra conversa. Nova sessão começa sem alvo. Na chamada síncrona, o terminal inclui evidências. Com arquivo de diálogo, a execução ocorre em segundo plano e a consulta de estado traz o resumo. A análise não concede aceite automático.

## Configuração privada

Preservar a configuração `review` existente do Cursor IMEX (`workspace`, comando e timeout). `moah review contexto` confere executor, autenticação, MCP e skill existentes. Não armazenar PAT no MOAH para esta capacidade: o Cursor autenticado já possui o conector.

Salvar a referência de aceites fornecida por Airton fora do repositório, em diretório privado. O documento fonte é o arquivo `IMEX-fluxo-branches-aceites-releases.md` produzido na conversa; ele não é copiado para o Git por conter processo interno e casos reais. Consultar a revisão mais recente autorizada.

Exemplo de caminho privado (ajustar à máquina):

```bash
mkdir -p ~/.config/moah/imex
# Salvar o Markdown autorizado neste diretório, antes de iniciar o MOAH.
chmod 700 ~/.config/moah/imex
chmod 600 ~/.config/moah/imex/aceites.md
export MOAH_IMEX_ACCEPTANCE_RULES="$HOME/.config/moah/imex/aceites.md"
npm run moah -- voz pedido --dominio imex --texto "Analisa essa US 12345 se está completa"
```

12345 é exemplo sintético; usar um alvo autorizado para teste real. A referência deve existir, ser arquivo absoluto, não vazio e ter até 120 KB. Sem referência, o adaptador não inicia a auditoria e informa a configuração faltante. Não promete conformidade com regras ausentes. Não instala nem altera a máquina pessoal de Airton.

## Responsabilidades

| Camada | Responsabilidade |
|---|---|
| `domain/completeness.ts` | Reconhecer pedido, número/link, ausência de alvo e repetição contextual |
| `application/voice/voice-dialogue.ts` | Isolar domínio/sessão, esclarecer o número e delegar leitura fresca |
| `application/actions/review-delegation.ts` | Preparar auditoria, contrato JSON e controles existentes de execução |
| `infrastructure/review/cursor-review.ts` | Ler referência privada e chamar o mesmo Cursor em modo ask |
| Cursor IMEX/MCP | Consultar dados atuais, interpretar regras e devolver evidências/pendências |

A auditoria verifica repositórios/PRs, destinos, código final, aprovações, comentários, políticas, dependências, RC vigente, justificativas, campos e testes. Incerteza é relatada como Não verificado/Pendente de decisão. Tags e status isolados não comprovam integração; existir branch RC não comprova vigência. O diagnóstico não cria PR, não faz cherry-pick, não altera votos/cards nem executa scripts.

## Aceite e limites

- Testes sintéticos exercitam número/link, esclarecimento, repetição com nova execução e domínio distinto.
- Testes de fonte privada cobrem ausência, caminho relativo, inexistência, vazio e limite.
- Não existe prova com MCP, Cursor autenticado, modelo local ou microfone nesta entrega.
- “Concluido” no envelope indica que o executor devolveu um diagnóstico; não significa US sem pendências. A conclusão vem no resumo.
- O transporte `ask` e o escopo de leitura existentes são reaproveitados; isso não constitui sandbox de rede nem garantia de permissões dos MCPs. Usar credenciais de leitura quando disponíveis e auditar os acessos do executor.
- No remoto de origem, esta branch não inclui mudanças de outras conversas ainda não mescladas. Validar conflitos ao integrar com o MOAH local em evolução.

## Roteiro real de Airton

1. Configurar arquivo privado e executar `moah review contexto`.
2. Consultar uma US conhecida; comparar os links e o relatório com Azure.
3. Alterar o estado fora do MOAH e pedir “analisa novamente”; confirmar nova consulta e resultado atualizado.
4. Conferir falta de RC, RC promovida, três destinos já atendidos e política de squash com exemplos autorizados, sem versionar dados reais.
5. Testar os mesmos pedidos no microfone, encerramento e nova sessão.
6. Não marcar hardware/MCP validados até registrar evidência dessa execução.
