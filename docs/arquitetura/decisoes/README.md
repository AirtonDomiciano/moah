# Registro de decisões arquiteturais (ADRs)

Decisões de desenvolvimento do MOAH ficam nesta pasta; ideias e preferências continuam em docs/produto/historico.md e ideias.md. Não guardar memória privada do runtime aqui.

| ADR | Decisão | Estado |
| --- | --- | --- |
| [0001](0001-node-typescript-e-entrega-inicial.md) | Node.js/TypeScript e primeiro recorte pela CLI | Aceita; recorte da CLI implementado no prompt 00 |
| [0002](0002-base-conhecimento-engenharia.md) | Base de conhecimento por categorias | Substituída pela ADR 0004 |
| [0003](0003-persistencia-sqlite-cli.md) | Node 22, npm e SQLite da CLI | Aceita para o recorte do prompt 00 |
| [0004](0004-documentacao-por-responsabilidade.md) | Documentação em quatro responsabilidades | Aceita; substitui a organização da ADR 0002 |
| [0005](0005-conversa-texto-e-provedor.md) | Conversa por texto, adaptador HTTP e simulador | Aceita para o contrato; modelo real pendente |
| [0006](0006-obsidian-e-graphify.md) | Obsidian e Graphify | Direção aceita; integração não implementada |
| [0007](0007-ollama-qwen35-9b.md) | Ollama local e candidato qwen3.5:9b | Escolha registrada; download aguardando autorização |
| [0008](0008-politica-e-aprovacao.md) | Política allow/ask/deny e aprovação de uso único | Aceita no recorte do prompt 14; sem sandbox |
| [0009](0009-volume-e-backup-sqlite.md) | Volume configurável e backup consistente | Aceita no recorte local; migração real não executada |
| [0010](0010-servico-e-fila.md) | Fila persistente e serviço de um processo | Aceita; unidade permanente não instalada |
| [0011](0011-agenda-sintetica.md) | Agenda e lembretes sem modelo | Aceita para fixture; conector real pendente |
| [0012](0012-importacao-de-reuniao.md) | Importação de transcrição em texto | Aceita para fixture; análise real pendente |
| [0013](0013-voz-por-nome.md) | Ativação por nome e painel de voz | Fixture testada; headset medido; nome falado pendente |
| [0014](0014-lembrete-persistente.md) | Lembrete local na fila, com retomada sem acumular atraso | Aceita no teste automático; JBL em aberto |
| [0015](0015-lembrete-no-turno.md) | Lembrete só depois do turno, com nova leitura da fila | Aceita no teste automático; JBL ouviu a espera da resposta; cancelamento e retomada sem relato |
| [0016](0016-consulta-falada-de-rotina.md) | Voz lê pendências e checkpoint no domínio da sessão | Aceita no teste automático; JBL da consulta em aberto |
| [0017](0017-resumo-falado-do-dia.md) | “Como está meu dia?” reúne agenda, pendências e checkpoint | Aceita no teste automático; JBL em aberto |
| [0018](0018-avisos-proativos-da-agenda.md) | Avisos de reuniões próximas no laço Imex, pela fila local | Aceita no teste automático; JBL em aberto |
| [0019](0019-consulta-yogurt.md) | Consulta local das reuniões do Yogurt, só leitura | Aceita no teste automático; aplicativo ainda não instalado |
| [0020](0020-participacao-na-reuniao.md) | Avisos de reunião em segundo plano e participação por voz ou página do Meet | Aceita no teste automático; agenda real, JBL e extensão sem prova |
| [0021](0021-delegacao-de-review-imex.md) | Review da IMEX delegado ao Cursor Agent, só análise | Aceita no transporte simulado; review real ainda não executado |
| [0022](0022-entrada-padrao-do-pipewire.md) | Captura segue a entrada padrão do PipeWire; JBL e webcam ficam explícitos | Aceita na simulação; prova no Debian em aberto |
| [0023](0023-conversa-de-voz-continua.md) | Depois de MOAH a sessão continua; 30 s sem fala voltam ao nome | Aceita no teste automático; microfone em aberto |
| [0024](0024-interpretacao-da-fala.md) | Fala incerta vira proposta; o modelo não executa | Aceita no teste automático; microfone em aberto |
| [0026](0026-descoberta-de-recursos.md) | Catálogo local do SSD, sem caminho fixo e sem executar o que for encontrado | Aceita no teste automático e numa varredura real somente leitura |
| [0027](0027-playwright-leitura-imex.md) | Playwright direto para leitura manual restrita de US | Implementação inicial; navegador e Azure pendentes |

## Processo

Numerar sequencialmente: NNNN-titulo.md. Registrar data, estado (proposta, aceita, substituída), contexto, decisão, alternativas, consequências e validação. Distinguir pedido do usuário de escolha técnica do implementador. Mudança importante ganha nova ADR apontando a substituída; não apagar história.

Escolhas rotineiras não precisam virar ADR. Versões exatas e comandos verificados vão também nos manifests e relatórios de execução. Propostas anteriores de Python permanecem como histórico, superadas pela ADR 0001 para o núcleo do MOAH.

## Organização atual

[ADR 0004](0004-documentacao-por-responsabilidade.md) simplifica a documentação em quatro responsabilidades e substitui a organização da ADR 0002. ADRs 0001 e 0003 continuam preservadas nos arquivos desta pasta.

## Conhecimento visual

[ADR 0006 — Obsidian e Graphify](0006-obsidian-e-graphify.md): direção aceita, integração pendente. SQLite mantém estado; Obsidian visualiza notas; Graphify terá prova de conceito.

[ADR 0025 — Organização modular e dependências explícitas](0025-organizacao-modular-e-dependencias.md): mapa aplicado e migração incremental de Clean/Hexagonal/SOLID/DDD.
