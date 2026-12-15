# ADR 0026 — Catálogo local de recursos do SSD

- Data: 15/12/2026
- Estado: aceita no teste automático e numa varredura real somente leitura
- Origem: pedido explícito de Airton para eliminar caminhos fixos e localizar o workspace do Cursor IMEX

## Contexto

O review IMEX lia `review.workspace` como caminho absoluto. Esse caminho não existe mais. A memória da CLI continua em `~/.local/share/moah`, enquanto o volume de trabalho está em `/media/projetos`. A ADR 0009 já exige montagem e proíbe criar outra árvore quando o volume esperado falta. A ADR 0003 fixa `node:sqlite`, WAL e migração versionada.

## Decisão

- Guardar o catálogo na migração 6 do mesmo SQLite, em `catalog.sqlite` dentro de `/media/projetos/Agents/moah-data` quando `/media/projetos` está montado.
- Identificar recurso por inode. Nome, caminho e `origin` Git não fundem clones.
- Recurso ausente na varredura fica `indisponivel`. O id permanece.
- Classificar o domínio pelo primeiro diretório e permitir correção manual.
- Não executar o que for encontrado. MCP descoberto não é iniciado.
- Não acoplar a varredura ao `voz uso`. O watch é comando próprio e não substitui a reconciliação periódica.
- Copiar a memória com `backup()` só por `dados preparar --confirmar sim`, sem apagar a origem e sem copiar credenciais, voz ou modelos.

## Alternativas

- Usar só o caminho configurado: mantinha o review preso ao diretório removido.
- Tratar o nome da pasta ou a URL Git como id: juntaria clones e perderia a trilha de uma pasta renomeada.
- Passar a CLI a gravar direto no SSD: as contas Google e a voz ficariam inacessíveis, porque não foram copiadas.
- Varrer com modelo de linguagem: desnecessário e vazaria estrutura do disco para um processo de inferência.

## Consequências

O inventário em `moah-data/inventory` é regenerável e fica fora do Git. O banco de casa permanece a fonte operacional da memória até uma mudança explícita de `MOAH_DATA_DIR`. Vários workspaces Cursor exigem seleção. A descoberta não autentica o Cursor.

## Validação

`npm test` em 15/12/2026: arquitetura verificada e 290 testes passaram. A varredura real e a cópia do SQLite estão em [operação](../../operacao/workspace-discovery.md).
