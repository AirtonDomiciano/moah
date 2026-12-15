# Descoberta de recursos no SSD

Data: 15/12/2026. Decisão: [ADR 0026](decisoes/0026-descoberta-de-recursos.md). Operação: [workspace discovery](../operacao/workspace-discovery.md).

## Problema

Projetos, agentes, skills e workspaces do Cursor estavam presos a caminhos absolutos. O workspace configurado para o review IMEX, `/media/projetos/IMEX/WEB/agent-code-review/ia-work`, não existe. O diretório real está em `/media/projetos/IMEX/WEB/Outros/agent-code-review/ia-work`.

## Contrato

O catálogo fica no SQLite do MOAH, migração versão 6, arquivo `catalog.sqlite` em `/media/projetos/Agents/moah-data` quando o volume `/media/projetos` está montado. `MOAH_DATA_DIR` ou `MOAH_CATALOG_DIR` apontam para outro diretório em teste. Se o SSD não está montado, a descoberta falha e não cria banco em outro lugar.

Cada recurso tem id estável, nome, tipo, domínio, caminho relativo à raiz, id da raiz, fingerprint do conteúdo observado, capacidades, metadados de uma lista fechada, status e três instantes: primeira descoberta, última atualização e última verificação. O status `indisponivel` conserva o histórico. `ambiguo` aparece quando o mesmo inode corresponde a mais de um registro.

A identidade não é o nome da pasta. A correspondência usa o inode do diretório ou do arquivo indicador. O caminho só reaproveita um registro quando o inode confere ou ainda não havia inode. Dois clones do mesmo `origin` Git permanecem dois recursos. URL de remote perde usuário e senha antes de entrar no fingerprint.

Domínios iniciais, pelo primeiro segmento do caminho:

| Segmento | Domínio |
| --- | --- |
| `IMEX` | `imex` |
| `Aluai` | `aluai` |
| `Projetos` | `pessoal` |
| `Airton System` | `pessoal` |
| `Agents` | `agentes` |
| demais | `nao-classificado` |

`discovery classificar` grava um domínio manual que sobrevive às varreduras seguintes. Achar um recurso não autoriza execução, leitura de segredo nem ativação de MCP.

## Varredura

O walker lê nomes e arquivos indicadores pequenos. Não carrega o conteúdo integral da árvore, não entra em `node_modules`, `dist`, `build`, `.angular`, `.venv`, `__pycache__`, `caches`, `.cache`, `$RECYCLE.BIN`, `System Volume Information`, `.Trash-1000` nem em `Agents/moah-data`. Não desce em `.git` além de `HEAD` e `config`, e não desce em `blobs` de um layout Ollama. Não segue link simbólico. Link para fora da raiz é contado e não revela o alvo. Link interno não duplica o projeto, porque o diretório real já entra pela árvore. Inode repetido interrompe ciclo. Erro de permissão vira recurso marcado e a varredura continua.

A concorrência da listagem é 6 diretórios por leva. `discovery scan` é completo. `discovery refresh` reutiliza a assinatura de nomes e de mtimes dos indicadores. `discovery watch` escuta `fs.watch` recursivo, espera 1,5 s de silêncio e ainda faz uma varredura completa a cada 15 min. A voz não dispara essa varredura.

## Review IMEX

`agentes diagnostico` separa workspace descoberto, workspace autorizado no catálogo, caminho configurado, existência desse caminho, Cursor instalado, Cursor autenticado, skill `review-us-imex` encontrada no SSD, skill visível para a CLI, MCP configurado pelo nome dos servidores e MCP operacional pela lista da CLI. A lista da CLI só roda quando o workspace configurado existe. Nenhum `mcp.json` encontrado é executado.

Há vários workspaces com `.cursor` ou `AGENTS.md`. A CLI não escolhe um. `agentes selecionar --id` marca autorização no catálogo. `--aplicar sim` é o único modo que grava `review.workspace`.
