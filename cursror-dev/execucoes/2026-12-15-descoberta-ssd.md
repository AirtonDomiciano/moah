# 2026-12-15 — Descoberta de recursos no SSD

Branch: `feature/agent-discovery`, a partir de `voice-ultron-for-moah`. Sem merge.

## Escopo

Catálogo SQLite dos recursos em `/media/projetos`, comandos `discovery`, `agentes`, `projetos` e `dados preparar`, e diagnóstico do workspace Cursor IMEX. A voz não dispara varredura.

## Verificações

- `npx tsc --noEmit` passou.
- `npm test` passou: arquitetura com 54 dependências legadas explícitas, 3 testes de arquitetura e 290 testes de comportamento.
- Varredura fria: 17.117 diretórios, 443 recursos inseridos, 37.831 ms, RSS 117.809.152 bytes.
- Varredura seguinte: 11.669 diretórios, 0 inserções, 20 indisponíveis, 2.482 ms, RSS 99.790.848 bytes. Integridade `ok`.
- `dados preparar --confirmar sim`: origem e destino com integridade `ok` e 2 registros. A origem continuou na versão 5. `contas` não foi copiada. WAL de origem com 0 byte.

## Cursor IMEX

O caminho configurado não existe. O diretório com `.cursor` é `IMEX/WEB/Outros/agent-code-review/ia-work`. Cursor instalado, não autenticado. Skill `review-us-imex` ausente. MCP operacional não consultado. Nenhum workspace foi autorizado e o `config.json` não mudou.

## Limites

A memória diária segue em `~/.local/share/moah` porque voz, contas, Ollama, Imex e agenda não foram movidos. A descoberta não executa o que encontra.
