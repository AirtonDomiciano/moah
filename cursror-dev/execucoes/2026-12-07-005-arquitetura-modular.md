# Organização modular — capítulo 1

Data: 07/12/2026. Issue: [11](https://github.com/AirtonDomiciano/moah/issues/11). Origem: pedido direto de Airton nesta sessão; não houve prompt numerado do Cursor. Base final: `cae043a956b9013ab0b7830d88c8563906f613d7`, branch `fix/dialogo-contextual-geral`. Branch de entrega: `refactor/arquitetura-modular`.

## Resultado

Casos de uso agrupados por capacidade e adaptadores de armazenamento, áudio e review agrupados por responsabilidade. Fábrica do modelo em composição; contrato de resolução independente da infraestrutura. Imports e caminhos de assets ajustados. O novo contexto de conversa e clima do commit recebido durante a execução foi preservado e incluído no mapa.

O build remove `dist` antes da compilação para não deixar módulos de caminhos anteriores. Não há facades de compatibilidade para imports internos antigos. Comandos da CLI e locais de dados permanecem.

Decisão e avaliação de Clean, Hexagonal, SOLID, DDD e monólito modular na [ADR 0025](../../docs/arquitetura/decisoes/0025-organizacao-modular-e-dependencias.md). [Mapa atual](../../docs/arquitetura/estrutura/README.md) e [movimentos](../../docs/arquitetura/estrutura/movimentos.json).

## Verificações reais

Node 22.23.0, TypeScript 5.9.3. O Node padrão do ambiente era 24.22.3; as verificações finais usaram o binário 22.23.0 disponível no ambiente, no intervalo exigido pelo projeto.

| Verificação | Resultado |
| --- | --- |
| `npm run typecheck` | passou |
| `npm run check:architecture` | passou, 55 dependências legadas explícitas |
| `npm run test:architecture` | 3 testes passaram |
| `npm test` na base original `cae043a`, checkout separado | 174 testes: 167 passaram, 7 falharam |
| `npm test` na reorganização sobre a mesma base | 174 testes de comportamento: 167 passaram, as mesmas 7 falharam; mais 3 testes arquiteturais passaram |
| `git diff --check` | passou |

As falhas equivalentes foram comparadas pelos nomes e erros:

- Três testes de CLI exigem stderr vazio; o ambiente injeta o aviso experimental `UNDICI-EHPA` antes da aplicação.
- Três testes Python/voz leem o manifesto privado `~/.local/share/moah/voz/runtime.json`, ausente neste ambiente.
- Um teste de Yogurt não consegue abrir socket Unix local: `listen EPERM`.

Não foram suprimidas falhas, alteradas as expectativas desses testes ou criados dados privados para fazê-los passar. A suíte completa não está verde neste ambiente. O resultado equivalente é evidência de ausência de novas falhas observadas, não prova de equivalência total.

## Limitações e próximo recorte

Não houve teste real no Debian/JBL, GPU, agenda Google ou endpoints externos. O diálogo continua extenso, aplicação ainda conhece persistência/configuração e não existem bounded contexts DDD isolados. O controle de imports não verifica todos os efeitos globais ou ciclos.

Próximo recorte recomendado: extrair uma porta de memória em `application/memory` e implementar SQLite em `infrastructure/storage`, começando por `work-log.ts`. Critério: remover seus imports de SQLite/infraestrutura da lista legada, manter transação, locks e isolamento por domínio, e preservar os testes de persistência. Os demais recortes estão no mapa; continuam planejados.
