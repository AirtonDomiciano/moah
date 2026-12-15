# MOAH e seu ecossistema

[Arquitetura](README.md) · [Mapa do código atual](estrutura/README.md)

**Como ler os diagramas** — A estrutura do SSD é a informada por Airton. O MOAH já tem CLI, diálogo, memória SQLite e adaptador de análise do Cursor IMEX. Os diagramas mostram a arquitetura proposta para integrar esses componentes. A descoberta automática, o registro por manifesto e o acionamento genérico de ferramentas ainda são planejados.

[1. Estrutura](#1-estrutura) · [2. Responsabilidades](#2-responsabilidades) · [3. Descoberta](#3-descoberta) · [4. Registro](#4-registro) · [5. Execução](#5-execução) · [6. Orquestração](#6-orquestração)

## 1. Estrutura

A raiz configurável é `/media/projetos`. Os nomes sob Ferramentas são exemplos planejados. Este documento fica versionado no repositório do MOAH.

```mermaid
flowchart TD
    SSD["SSD de projetos"] --> A[Agents]
    SSD --> I[IMEX]
    SSD --> L[Aluai]
    SSD --> P["Projetos e Airton System"]
    SSD --> O["outros · sem classificação"]
    A --> M[moah]
    A --> D[moah-data]
    A --> F[Ferramentas]
    A --> X[ias-auxiliares]
    A --> G[diagramas]
    F --> W[workspace-discovery]
    F --> J[project-launcher]
```

A pasta `moah-data` é o destino proposto para os dados locais. O caminho efetivo depende de `MOAH_DATA_DIR`, `MOAH_CONFIG_DIR` e dos padrões XDG. Criar a pasta por si só não migra o banco.

## 2. Responsabilidades

```mermaid
flowchart TD
    U["Voz ou texto"] --> M["MOAH · interpreta o pedido"]
    M --> R["Resolve contexto e permissões"]
    R --> C["Consulta catálogo e memória"]
    C <--> DB[("SQLite")]
    R --> A["Adaptador da capacidade"]
    A --> F["Ferramenta · operação específica"]
    A --> E["Agente · análise especializada"]
    F --> V["MOAH · valida o resultado"]
    E --> V
    V --> S["Resposta ao usuário"]
```

| Local | Responsabilidade |
|---|---|
| `moah/` | Diálogo, políticas, leitura inicial dos manifestos, catálogo e adaptadores |
| `Agents/Ferramentas/` | Utilitários independentes com seus próprios runtimes e contratos |
| `Agents/ias-auxiliares/` | Agentes auxiliares e suas configurações específicas |
| `Agents/moah-data/` | Destino planejado para banco, configurações, inventário regenerável e backups |
| Workspace autorizado da IMEX | Regras corporativas, skill de review e integração com o Azure DevOps |

O SSD informa quais recursos existem. O SQLite guarda o índice e o estado local. A agenda e o board continuam sendo as fontes oficiais para compromissos e ocorrências.

## 3. Descoberta

O núcleo lê os manifestos diretamente em `Agents/Ferramentas`. Assim ele consegue localizar a própria ferramenta que fará a varredura mais ampla.

```mermaid
flowchart TD
    A{"Raiz disponível?"} -->|Não| B["Preservar catálogo e indicar SSD indisponível"]
    A -->|Sim| C["Localizar tool.json sem executar código"]
    C --> D{"Manifesto válido e entrada dentro da pasta?"}
    D -->|Não| E["Registrar motivo e ignorar candidato"]
    D -->|Sim| F["Registrar metadados permitidos"]
    F --> G{"Scanner autorizado e disponível?"}
    G -->|Não| H["Manter descoberta básica"]
    G -->|Sim| I["Mapear projetos, agentes e workspaces"]
    I --> J["Reconciliar catálogo"]
```

Ignorar dependências, caches, lixeira, dados internos e links que saiam da raiz. Não coletar credenciais, arquivos de ambiente ou conteúdo de conversas.

## 4. Registro

Exemplo proposto para `Agents/Ferramentas/workspace-discovery/tool.json`.

```json
{
  "id": "workspace-discovery",
  "name": "Workspace Discovery",
  "version": "1.0.0",
  "runtime": "node",
  "entrypoint": "dist/index.js",
  "capabilities": ["projects.discover", "agents.discover"],
  "permissions": ["filesystem.read"]
}
```

```mermaid
flowchart TD
    A["Candidato validado"] --> B{"Identidade no catálogo"}
    B -->|Nova| C["Criar registro sem autorização"]
    B -->|Confirmada| D["Atualizar caminho relativo e versão"]
    B -->|Ambígua| E["Solicitar seleção e bloquear execução"]
    C --> F[("SQLite")]
    D --> F
    F --> G{"Permissões e identidade verificadas?"}
    G -->|Sim| H["Expor capacidades autorizadas"]
    G -->|Não| I["Manter registro indisponível para execução"]
```

As permissões declaradas são solicitações. Reavaliar a autorização quando a entrada executável ou os privilégios mudarem. Só marcar recursos ausentes após uma varredura completa da raiz acessível. Preservar o histórico em caso de remoção.

## 5. Execução

Exemplo planejado de abertura de dois projetos. A seleção do usuário resolve a ambiguidade entre frontend e backend.

```mermaid
sequenceDiagram
    actor U as Airton
    participant M as MOAH
    participant D as SQLite
    participant F as Project Launcher
    participant C as Cursor
    U->>M: Abre o Ledger
    M->>D: Buscar projetos Ledger
    D-->>M: ledger-api e ledger-web
    M-->>U: Frontend, backend ou ambos?
    U->>M: Ambos
    M->>M: Validar caminhos e autorização
    alt Ferramenta autorizada e alvos válidos
        M->>F: Solicitar abertura dos dois projetos
        F->>C: Abrir workspaces
        C-->>F: Resultado por projeto
        F-->>M: Devolver resultados
        M-->>U: Informar o resultado de cada abertura
    else Caminho inválido ou acesso negado
        M-->>U: Explicar o impedimento
    end
```

## 6. Orquestração

O adaptador do Cursor IMEX já existe. Sua disponibilidade depende do workspace, autenticação, skill e MCP. Os demais agentes abaixo são exemplos de expansão.

```mermaid
flowchart TD
    M[MOAH] --> D{"Qual tarefa?"}
    D -->|Review de US| I["Cursor IMEX"]
    D -->|Projeto Ledger| L["Agente Aluai · planejado"]
    D -->|Inglês| E["Agente de inglês · planejado"]
    D -->|Operação local| F["Ferramenta autorizada · planejada"]
    I --> P{"Workspace e integrações prontos?"}
    P -->|Não| B["Informar que o pedido não foi enviado"]
    P -->|Sim| C["Delegar análise somente leitura"]
    C --> R["Validar resultado e atualizar estado"]
    L --> R
    E --> R
    F --> R
    R --> U["Responder ao usuário"]
    B --> U
```

Enviar somente os dados necessários ao agente autorizado. Distinguir espera na fila, envio ao executor e conclusão. Um pedido de análise não autoriza publicar comentários, votar ou alterar código.
