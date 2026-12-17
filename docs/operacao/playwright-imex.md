# Playwright — leitura no Azure DevOps

Capítulo 1 da [issue 21](https://github.com/AirtonDomiciano/moah/issues/21). O MOAH ganha um conector Chromium com Playwright 1.66.0. É um comando manual e opcional, ainda não uma ferramenta exposta ao Qwen, MCP ou voz. Não há aprovação corporativa ou acesso real demonstrado nesta rodada.

## Preparar no Debian

No checkout da branch, com Node 22 e a sessão gráfica do usuário:

```bash
npm ci
npx playwright install chromium
npm run build

# Exemplo SINTÉTICO. Substitua pelos nomes autorizados na sua empresa.
export MOAH_BROWSER_ENABLED=true
export MOAH_BROWSER_AZURE_ORG=empresa-sintetica
export MOAH_BROWSER_AZURE_PROJECT='Projeto Teste'

npm run moah -- browser ajuda
npm run moah -- browser autenticar --dominio imex --confirmar sim
```

A última invocação abre um Chromium separado; entre na conta permitida manualmente (inclusive MFA, se necessário), confirme que está no projeto certo e feche a janela. Existe um limite de cinco minutos. O encerramento da janela **não comprova** autenticação bem-sucedida.

```bash
npm run moah -- browser us 12345 --dominio imex --confirmar sim
npm run moah -- browser us 12345 --dominio imex --confirmar sim --json
```

A saída contém referência à página, título e snapshot de acessibilidade limitado a 8.000 caracteres. Não interpreta campos financeiros nem faz code review. Se a página exigir login, redirecionar, não apresentar o formulário esperado ou depender de requisições bloqueadas, a consulta falha sem inventar resultado. A UI do Azure pode fazer POSTs de consulta: neste recorte eles também são bloqueados; ajustar isso exige prova e revisão de endpoints. Prefira a API oficial caso o bloqueio impeça consulta de work items. Não remova o sandbox para contornar uma falha do Chromium.

O perfil de navegador fica em `$MOAH_DATA_DIR/browser-profiles/imex/<organização>/<projeto>`, ou no diretório de dados padrão. Não use seu perfil habitual do Chrome. Não faça commit, exportação ou sincronização da pasta. O comando exige que o perfil esteja em diretórios privados do próprio usuário, fora do checkout; o usuário deve garantir que o diretório pai também esteja protegido. A autenticação é manual: não passe senha, PAT ou cookies ao MOAH. Use conta corporativa permitida, preferencialmente com privilégios apenas de leitura.

Para desativar, `unset MOAH_BROWSER_ENABLED`. Para revogar a sessão, encerre o navegador, saia da conta ou use o mecanismo corporativo de revogação; preserve o perfil somente enquanto autorizado. Nenhum texto de página é registrado no banco, no modelo ou em telemetria pela ferramenta; cuidado ao redirecionar a saída para arquivos, pois contém dados empresariais. Não compartilhe snapshots reais publicamente.

## Limites da execução

- Opt-in de ambiente, domínio `imex`, confirmação manual `sim`, organização/projeto configurados, ID numérico. Não aceita URL livre nem instruções do modelo.
- O login é uma janela manual de uso humano. A leitura automática não realiza cliques, preenchimento, uploads, downloads ou chamadas de escrita; intercepta métodos diferentes de GET/HEAD, bloqueia redirects interceptados, WebSockets e service workers. Permite subrecursos GET/HEAD da organização configurada e CDN de assets. O GET não é garantia de ausência de efeitos de servidor e este controle de aplicação não é um sandbox de rede/SO; o Chromium roda com sandbox habilitado.
- O alvo principal é construído pelo código, conferido antes e depois da captura. A permissão da conta Azure continua indispensável. O perfil não é compartilhado por outro domínio ou projeto. Não há suporte a várias sessões simultâneas no mesmo perfil.
- Sem envio do snapshot ao LLM, execução de conteúdo recuperado, integração MCP ou roteamento de voz; são capítulos futuros. Não há leitura de boards, PRs, comentários estruturados nem aprovação de PRs neste capítulo.

## Validação

```bash
npm run typecheck
npm test
MOAH_BROWSER_FIXTURE=true node --test dist/tests/browser-azure.test.js
```

A fixture usa conteúdo sintético interceptado e não acessa Azure. A execução real depende de Chromium instalado; por padrão, a suíte não abre navegador. A prova de aceite no Debian precisa validar login manual, uma US autorizada, negativa para outro domínio, erro quando a sessão expirar e ausência de publicação. Só depois discutir MCP e voz usando uma capacidade restrita de leitura, sem dar ao modelo acesso genérico a todos os métodos do Playwright.
