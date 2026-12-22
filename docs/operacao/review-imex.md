# Review de US da IMEX

A CLI pede uma análise ao Cursor Agent e devolve o JSON. Ela não publica comentário, altera voto ou modifica código. O diálogo pessoal e o da IMEX podem encaminhar um pedido inequívoco. Uma pergunta sobre capacidade consulta disponibilidade. Corrigir a proposta exige outra confirmação. A sessão contínua registra tarefas locais e consulta o estado sob demanda. Consulte a [validação com executor simulado](../diagnosticos/voice-ultron-estabilizacao.md).

## Disponibilidade e fila na voz — 22/12/2026

O diálogo usa o mesmo `preflight` da consulta de capacidade antes de criar cada tarefa na fila. Sem autenticação confirmada, workspace, comando, MCP ou skill exigidos, informa brevemente que a integração precisa de ajustes e que a US não foi enviada. Os impedimentos verificados ficam no campo `terminal` da saída estruturada do pedido e no contexto temporário para explicação sob demanda; a fala e o log `resultado=` usam a versão curta. Não cria arquivo de tarefa nem inicia worker para esse alvo. Falha ao inspecionar o contexto também bloqueia o enfileiramento, sem expor a exceção privada. Recuperar a integração não reenvia pedidos automaticamente: um novo pedido explícito segue o fluxo de autorização existente.

Na [issue 24](https://github.com/AirtonDomiciano/moah/issues/24), Airton pediu fala direta e explicação gradual. Dúvida sobre a resposta sem ponto indicado pergunta “Em qual parte você ficou com dúvida?”. Se o ponto já foi indicado, o modelo recebe o histórico e os detalhes verificados para explicar somente esse ponto. Pedidos classificados como explicação não podem executar ferramentas nem consumir propostas. O terminal preserva os detalhes técnicos; não se promete correção automática da configuração. A classificação e qualidade do texto com Qwen/JBL ainda precisam de prova real. [Evidências](../../cursror-dev/execucoes/2026-12-22-voz-resposta-direta.md).

A fila local não comprova envio ao Cursor. Enquanto `enviado` é falso, a fala informa que o envio ainda não foi confirmado. O worker mantém sua própria verificação, pois a disponibilidade pode mudar depois da checagem inicial. Se houver falha, a consulta de estado informa o resultado registrado, sem reenviar. Num lote parcialmente aceito, cada US mantém seu próprio estado. Não há aviso automático de conclusão nesta entrega. Evidências: [cenário 2, issue 23](../../cursror-dev/execucoes/2026-12-22-voz-cenario-2.md).

O workspace e o restante da configuração privada ficam em `~/.config/moah/config.json`, fora do Git:

```json
{
  "review": {
    "comando": "cursor",
    "workspace": "/caminho/absoluto/do/workspace",
    "timeoutMs": 900000
  }
}
```

Em 03/12/2026 o workspace conferido nesta máquina foi `/media/projetos/IMEX/WEB/agent-code-review/ia-work`. Esse valor foi gravado só no `config.json` local.

Em 14/12/2026 o diretório privado configurado estava ausente. A presença da CLI é testada separadamente. Sem workspace válido o MOAH não consulta os MCPs de outro projeto.

## Conferir o executor

```bash
npm run moah -- review contexto
```

O comando consulta a CLI `cursor agent`, a autenticação, o workspace, os nomes dos MCPs e se `review-us-imex/SKILL.md` está numa pasta que essa CLI carrega. Não envia prompt de review e não escreve no Azure.

As pastas verificadas são `.cursor/skills`, `.cursor/skills-cursor`, `.cursor/plugins`, `.claude/skills`, `.claude/plugins`, `.codex/skills`, `.grok/skills` e `.agents/skills`, no workspace e no diretório pessoal. Um arquivo só no store de agente não entra nessa lista.

## Pedir a análise

Quando a conferência passar:

```bash
npm run moah -- review us <número>
```

O domínio é `imex`. O escopo é `analise`. O processo é um só:

`cursor agent --print --mode ask --output-format json --trust --approve-mcps --workspace <caminho>`

Não há `--force` nem `--yolo`. A resposta precisa repetir o identificador da execução, o domínio, a US e o escopo. Timeout, cancelamento, autenticação recusada, JSON incompatível ou encerramento sem JSON não disparam outro envio.

O resultado sai no terminal. Não entra no SQLite.

## O que a conferência de 03/12/2026 encontrou

- CLI do agente: `2026.12.02-8b70b6c`, junto do Cursor `3.26.16`.
- `cursor agent status`: sem login. Um prompt de prova, sem ferramentas, terminou com código 1 e a mensagem de autenticação, sem JSON.
- `cursor agent mcp list`: `devops-imex` e `Azure MCP Server` prontos. O servidor de arquitetura não apareceu.
- A skill `review-us-imex` existe fora das pastas da CLI. O MOAH não a copiou.

Enquanto login ou skill faltarem, `moah review us` para antes do prompt. Para destravar o envio: `cursor agent login` e colocar a skill já existente em `~/.agents/skills/review-us-imex/` ou em `<workspace>/.cursor/skills/review-us-imex/`, sem trazer o texto para o repositório do MOAH. A governança que o executor consultar continua sendo a dele.

O modo `ask` impede edição e shell. Não ficou provado que ele bloqueie uma escrita feita por MCP. O pedido e a pré-checagem mantêm o escopo em análise. `--approve-mcps` existe para a CLI não ficar parada numa aprovação interativa; não é autorização para publicar.
