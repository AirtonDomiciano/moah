# Operar a descoberta de recursos

Arquitetura: [workspace discovery](../arquitetura/workspace-discovery.md). A varredura não envia o SSD para serviço externo, não executa scripts encontrados e não grava segredo no catálogo.

## Comandos

```bash
npm run moah -- discovery scan
npm run moah -- discovery status
npm run moah -- discovery list --dominio imex --tipo projeto-node --disponivel sim
npm run moah -- discovery refresh
npm run moah -- discovery watch
npm run moah -- discovery doctor
npm run moah -- discovery classificar --id <id> --dominio imex

npm run moah -- agentes descobrir
npm run moah -- agentes listar
npm run moah -- agentes diagnostico
npm run moah -- agentes selecionar --id <id>
npm run moah -- agentes selecionar --id <id> --aplicar sim

npm run moah -- projetos listar
npm run moah -- projetos buscar --nome ledger

npm run moah -- dados estado
npm run moah -- dados preparar --confirmar sim
```

`--json` deixa a saída só em JSON. `--raiz` limita o teste a um diretório. Sem `--raiz`, a raiz é `/media/projetos` e o comando exige o ponto de montagem.

## Onde ficam os dados

| Uso | Caminho |
| --- | --- |
| Catálogo e inventário regenerável | `/media/projetos/Agents/moah-data/catalog.sqlite` e `inventory/` |
| Cópia consistente da memória | `/media/projetos/Agents/moah-data/moah.sqlite` |
| Backup dessa cópia | `/media/projetos/Agents/moah-data/migration/` |
| Memória ainda em uso pela CLI | `~/.local/share/moah/moah.sqlite` |

A cópia usa `backup()` do `node:sqlite`, confere `PRAGMA integrity_check` e a quantidade de registros antes e depois, não apaga a origem e não copia `contas`, `voz`, `ollama`, `imex` nem `agenda`. O WAL da origem estava com 0 byte em 15/12/2026; o SHM existia e não foi tratado como segunda origem. A versão do banco de casa permaneceu 5. Abrir a cópia depois pode criar sidecar WAL/SHM vazio ao lado dela.

Não aponte `MOAH_DATA_DIR` para `moah-data` se a sessão precisar de Google, voz ou Ollama: esses diretórios continuam em `~/.local/share/moah`. Se `/media/projetos` não estiver montado, `discovery` e `dados preparar` param sem criar outro banco.

## Medição de 15/12/2026

Varredura fria, antes de ignorar `.Trash-1000`: 17.117 diretórios, 450 observações, 443 recursos novos, 37.831 ms, RSS 117.809.152 bytes, 4 links fora da raiz, 0 erros de permissão.

Varredura seguinte, já ignorando a lixeira: 11.669 diretórios, 0 inserções, 423 atualizações, 20 recursos marcados indisponíveis, 2.482 ms, RSS 99.790.848 bytes. Integridade do catálogo: `ok`.

Disponíveis depois disso: 222 projetos, 154 agentes/skills/`AGENTS.md`, 116 skills, 7 MCPs, 58 diretórios com capacidade de workspace. Domínios disponíveis: agentes 26, aluai 30, imex 63, pessoal 132, não classificado 172.

`projetos buscar --nome ledger` devolveu dois projetos Aluai, `Ledgerweb` e `ledger-api`, e nenhum da IMEX.

## Cursor IMEX

- Configurado: `/media/projetos/IMEX/WEB/agent-code-review/ia-work` — não existe.
- Descoberto com `.cursor`: `/media/projetos/IMEX/WEB/Outros/agent-code-review/ia-work` — id `res_c68e6457-0af7-4a12-9c8b-31a7814b5449`.
- Cursor instalado: sim. Autenticado: não.
- Skill `review-us-imex`: não encontrada no SSD nem nas pastas que a CLI carrega.
- MCP configurado nos arquivos descobertos: só o nome `opspilot`, em material de aula. `devops-imex` não estava nesses `mcp.json`.
- MCP operacional: nenhum. A lista da CLI não rodou porque o workspace configurado está ausente.
- Há 30 workspaces candidatos. Nenhum foi autorizado e `review.workspace` não foi alterado.

Para autorizar só no catálogo:

```bash
npm run moah -- agentes selecionar --id res_c68e6457-0af7-4a12-9c8b-31a7814b5449
```

`--aplicar sim` grava o caminho no `config.json`. Isso continua sem autenticar o Cursor e sem subir MCP.

## Pendências

- Escolher o workspace e decidir se o `config.json` deve mudar.
- Autenticar a CLI do Cursor e repetir o diagnóstico com o workspace existente, para distinguir MCP configurado de MCP operacional.
- A skill `review-us-imex` não está no SSD.
- A memória diária, as contas Google e a voz continuam fora do SSD.
- `src/bootstrap/voice-readiness.ts` ainda cita `/media/projetos/models/ollama` como diretório de pesos.
- `discovery watch` não está instalado como serviço e não entra no `voz uso`.
