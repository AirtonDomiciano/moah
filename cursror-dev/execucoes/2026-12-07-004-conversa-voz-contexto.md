# Conversa de voz: contexto organizado e previsão

Data: 07/12/2026. Origem: pedido explícito de Airton para aplicar a experiência de conversa iniciada pelo nome. Base inspecionada: `223fe5d756d51a30e303e3f8a6e37bb06c06a2a3`, branch remota `fix/dialogo-contextual-geral`. O `main` retornava `da5f187`; a revisão encontrou e usou a branch com os ajustes novos. Implementação feita em checkout separado, sem publicação remota e sem acesso ao Debian de Airton.

## Entrega

- Separado `dialogue-context.ts`: identidade, naturalidade, catálogo, data/fuso, esclarecimento e previsão recente no contexto.
- `weather-dialogue.ts`: leitura pública Open-Meteo, cidade informada/configurada, hoje/amanhã, desambiguação, timeout de 12 segundos compartilhado entre as duas requisições, validação dos campos e evidência com validade de 15 minutos.
- O serviço meteorológico recebe só cidade/coordenadas. Não recebe histórico, token do modelo, domínio nem memória corporativa.
- Preservado o dia solicitado enquanto o usuário informa a cidade. Resultados com aeroporto de nome semelhante não impedem selecionar a cidade de nome exato; cidades de mesmo nome continuam exigindo esclarecimento.
- Histórico da sessão recebe a previsão; o modelo pode relacioná-la à fala seguinte sobre corrida. Previsão expirada não entra como evidência atual.
- Limpeza do contexto também no caminho genérico que encerra uma sessão degradada. A palavra de chamada isolada deixa de consumir uma inferência de conversa.
- Saudação inicial: “Opa, Airton! Pode falar.” Ela é programada e não demonstra inferência no modelo.
- Catálogo, contrato de produto, retomada e roteiro real atualizados. Ferramenta desconhecida não é considerada permitida.

## Verificações e evidências

Ambiente de teste: Node 22.23.0 obtido para os comandos de teste, sem alterar a exigência de Node do projeto. O Node padrão desta máquina é 24.22.3. TypeScript e dependências existentes foram reutilizados.

- `npm run typecheck`: passou.
- `npm run build`: passou.
- Diálogo/contexto/clima: 25 testes focados passaram. Respostas do modelo e HTTP meteorológico são fixtures; verificam contrato, continuidade, uso do resultado, encerramento, falhas, ambiguidade e expiração. Não avaliam raciocínio do modelo real.
- `python -m py_compile` dos três arquivos Python alterados: passou. Não equivale a execução dos testes acústicos.
- `git diff --check`: passou.
- Suíte original em worktree isolado em `223fe5d`: 169 testes, 165 passaram e 4 falharam.
- Suíte da entrega: 174 testes, 170 passaram e 4 falharam. As quatro falhas originais são três acessos a `~/.local/share/moah/voz/runtime.json` ausente e o socket Unix do teste Yogurt bloqueado com EPERM. Não alterar testes para ocultar essas dependências.
- A primeira execução também encontrou três falhas de comparação com stderr vazio causadas pelo aviso experimental do proxy HTTP deste ambiente. Repetição da base e da entrega usou `NODE_NO_WARNINGS=1` para retirar esse aviso ambiental, mantendo as quatro falhas funcionais/ambientais acima.
- Geocodificação pública real foi consultada para Pato Branco, PR e revelou cidade + aeroporto; a correção de nome exato tem regressão sintética. A primeira chamada completa excedeu o orçamento de consulta, sem fabricar resultado. A previsão isolada retornou HTTP 200 com campos válidos; o orçamento total foi ajustado de 8 para 12 segundos para acomodar as duas leituras. Após o ajuste, a chamada completa para Pato Branco, PR retornou `status=ok`, `tool=consultar_clima`, `hasSnapshot=true` e `needsCity=false`. Isso comprova consulta meteorológica nesta máquina, não reconhecimento de voz ou diálogo no modelo real.

## Ainda falta para encerrar o processo completo

1. Aplicar a entrega no checkout usado por Airton e registrar HEAD/build em execução.
2. Confirmar provedor, configuração, transporte e contrato do modelo real por texto. O commit novo contém a mensagem literal de indisponibilidade que não existia na cópia anterior `690bdfb`; isso explica a diferença entre as fotografias de código, sem provar qual processo produziu o log do Debian.
3. Validar previsão real no Debian, depois continuação e despedida no modelo real.
4. Validar JBL/câmera, ativação verdadeira, silêncio, troca de entrada e ausência de captura da síntese. Investigar áudio/STT se surgirem novamente transcrições que não correspondem à fala.
5. Interrupção durante TTS e aceite acústico em produção são capítulos próprios pendentes. Não promover ONNX ou alterar limiares nesta entrega.

Roteiro: [conversa de voz](../../docs/operacao/conversa-voz-teste.md). Contrato: [produto](../../docs/produto/conversa-voz.md).

Commit sugerido: `feat(voz): organizar contexto e consultar clima na conversa continua`.
