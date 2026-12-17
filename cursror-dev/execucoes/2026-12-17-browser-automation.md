# 17/12/2026 — Playwright capítulo 1

Issue [21](https://github.com/AirtonDomiciano/moah/issues/21), branch `feature/browser-automation`, base `fd4780e`. Pedido explícito: integrar Playwright ao MOAH. Recorte: CLI de leitura de uma US, perfil Chromium IMEX dedicado, opt-in e confirmação manual; arquitetura por portas, sem novas exceções. [ADR 0027](../../docs/arquitetura/decisoes/0027-playwright-leitura-imex.md).

## Evidência

- Playwright `1.66.0` e lockfile instalados. Typecheck e build passaram; Node 22.24.0 foi utilizado nos testes.
- `npm run check:architecture`: 54 exceções legadas, sem novas. Três testes do verificador passaram.
- `node --test dist/tests/browser-azure.test.js`: 5 passaram, 1 fixture de Chromium opt-in omitida. Cobre alvo, domínio, opt-in/confirmação, filtro de rede, conteúdo recuperado como dado, limite da captura e redirecionamento.
- `npm test`, Node 22 e sem `NODE_USE_ENV_PROXY` para as fixtures locais: branch 312 testes (304 passaram, 7 falharam, 1 omitido); base `fd4780e`, checkout separado com mesmos comandos e ambiente: 306 testes (299 passaram, 7 falharam). As mesmas sete falhas: dois cenários de agenda, lembrete/turno, presença de fala, dois cenários de voz e socket Yogurt. Nenhuma falha nova observada. A base não está verde neste executor.
- `MOAH_BROWSER_FIXTURE=true ...`: a tentativa de usar o Chromium do executor falhou antes de abrir por binário inexistente. `npx playwright install chromium` também não concluiu (download HTTP 403). Não houve teste com navegador real, Azure real, perfil autenticado, Qwen ou JBL. Não houve escrita no Azure. A fixture está disponível para execução no Debian após instalação.

## Próximo aceite

[Guia operacional](../../docs/operacao/playwright-imex.md): executar o teste sintético com o Chromium, configurar um projeto autorizado e autenticá-lo manualmente; ler uma US de teste autorizada e confirmar o tratamento de acesso expirado. Só depois decidir capacidade MCP/voz. Sem novos privilégios ou autorização de escrita. Esta entrega mantém aberta a issue para as validações restantes.
