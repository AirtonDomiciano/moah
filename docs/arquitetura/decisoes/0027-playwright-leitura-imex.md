# ADR 0027 — Navegação Playwright com leitura manual restrita

Data: 17/12/2026. Estado: implementação inicial, validação no navegador e Azure pendentes. Origem: pedido explícito de Airton de integrar Playwright ao MOAH, em branch independente. [Issue 21](https://github.com/AirtonDomiciano/moah/issues/21).

## Decisão

Usar Playwright como adaptador no processo Node.js, atrás da porta `AzureBrowserPort` e da validação do alvo. A CLI monta a implementação apenas depois de exigir opt-in, domínio IMEX e confirmação. Login manual em perfil privado separado; consulta retorna snapshot com fonte e limite, sem persistência e sem execução de instruções da página. Não alterar o motor de políticas, nem registrar a ferramenta no catálogo do modelo neste capítulo.

Uma API Azure é preferível para consultas estruturadas; Chromium é útil para páginas que exigem interação visual. Escolha técnica deste capítulo: biblioteca Playwright direta, não servidor MCP genérico, para limitar a superfície. Uma futura ferramenta MCP deve reutilizar a porta e a governança, não expor clique, avaliação arbitrária ou shell ao Qwen. A leitura de página pode exigir chamadas POST; a política inicial nega todas e falha de forma explícita. Nenhum login, conta ou acesso real foi comprovado.

## Consequências

Uma dependência npm versionada e Chromium instalado separadamente pelo operador. O domínio e o projeto vêm de configuração confiável, não de texto de página. Identidade local e restrições de rede/SO não são substituídas por filtros na aplicação. O perfil guarda cookies fora do Git; sua autenticação e revogação são responsabilidade do usuário. Consulte [operação](../../operacao/playwright-imex.md) e [segurança](../../desenvolvimento/seguranca/README.md).
