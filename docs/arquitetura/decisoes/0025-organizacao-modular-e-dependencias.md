# ADR 0025 — Organização modular e dependências explícitas

Data: 07/12/2026. Estado: aceita para o capítulo de organização. Origem: pedido explícito de Airton; escolha técnica detalhada nesta decisão. Issue: [11](https://github.com/AirtonDomiciano/moah/issues/11).

## Contexto

O repositório já separava domínio, aplicação, infraestrutura e CLI. A aplicação cresceu como uma lista de arquivos: diálogo acima de 1.300 linhas, agenda acima de 800, SQL e efeitos de sistema misturados a casos de uso. A existência das pastas não garantia a direção das dependências. A documentação anterior mostrava uma estrutura alvo diferente da implementação.

## Avaliação e decisão

| Abordagem | Aplicação no MOAH | Limite |
| --- | --- | --- |
| Clean Architecture | Domínio independente; casos de uso organizados por capacidade; composição separada | Migrar SQL/IO gradualmente; não declarar as camadas puras nesta etapa |
| Hexagonal | Portas pequenas para modelo, memória, agenda, áudio e executores; adaptadores concretos externos | Reutilizar `LlmProvider`, `ReviewExecutor` e `ReviewTransport`; demais portas são evolução, não entrega deste capítulo |
| SOLID | Responsabilidade explícita; interfaces pequenas; injeção de dependências externas | Sem interface para cada função e sem hierarquia de classes obrigatória; LSP exige equivalência de comportamento entre implementações |
| DDD | Vocabulário de sessão, memória, lembrete, agenda e delegação; capacidades identificáveis | Pastas não são bounded contexts completos. Pessoal, Imex e Aluai são escopos de dados, não três cópias dos mesmos serviços |
| Monólito modular | Manter um runtime TypeScript e o pipeline Python especializado | Sem microsserviços, broker, CQRS ou event sourcing sem necessidade comprovada |
| Organização por capacidade | Grupos dentro de `application`, adaptadores por tecnologia/responsabilidade | Preserva a estrutura conhecida e permite mudanças pequenas e revisáveis |

A direção desejada é entrada/composição → aplicação → domínio. Infraestrutura implementa contratos usados pela aplicação. A CLI atual ainda contém composição; sua extração total não faz parte deste capítulo.

## Entrega

Reorganização de arquivos e imports; operações concretas de backup/restauração em infraestrutura; fábrica do modelo de voz em `bootstrap`; contrato de resolução em aplicação. Os dois arquivos novos de conversa e clima de `cae043a` entram no mesmo mapa. Comandos públicos, dados e políticas de autorização são preservados.

`npm test` inclui verificação arquitetural e seus testes. O parser identifica imports estáticos, de tipos, reexports, `require` e imports dinâmicos. Exceções exatas registram 55 dependências legadas; novas violações falham, e exceções resolvidas devem ser apagadas. Não há geração automática da lista no fluxo normal. Alterá-la exige decisão revisada, não serve como correção de teste.

## Alternativas e consequências

Uma reescrita completa em módulos DDD com todas as portas elevaria o risco sobre a voz em evolução. Mover tudo para uma pasta `modules` sem alterar os limites apenas trocaria os caminhos. Mantivemos camadas conhecidas, organização por capacidade e migração incremental.

Imports diretos antigos deixam de funcionar; a CLI pública permanece. A compilação limpa `dist` antes de emitir os arquivos, evitando referências obsoletas. O mapa de movimentos ajuda a localizar referências históricas.

O verificador não prova ausência de IO global, ciclos ou isolamento entre capacidades. Ainda existem funções extensas e acoplamento de persistência. O [mapa atual](../estrutura/README.md) registra a sequência de migração e os critérios de fechamento. Não confundir organização aplicada com conclusão de Clean/Hexagonal/DDD.

## Validação

Resultados e limitações no [relatório do capítulo](../../../cursror-dev/execucoes/2026-12-07-005-arquitetura-modular.md). Testes automáticos não comprovam funcionamento no headset ou integrações reais.
