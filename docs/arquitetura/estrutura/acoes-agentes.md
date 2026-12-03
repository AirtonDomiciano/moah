# Ações e especialistas

O coordenador propõe uma operação tipada. A política avalia agente, domínio, ferramenta e escopo. Quando necessária, a aprovação se vincula à operação concreta. O executor revalida a autorização e registra o resultado. Cada especialista entrega resumo e evidências ao MOAH.

| Cenário | Comportamento esperado |
| --- | --- |
| Abrir RetaguardaWeb ou front e back da Aluai | Resolver catálogo e executar pelo adaptador do launcher com escopo explícito |
| Consultar e-mail IMEX | Usar conta e domínio autorizados com integração de leitura |
| Revisar US | A CLI delega a análise ao Cursor Agent em modo ask, depois da pré-checagem. Publicar continua ação própria. [ADR 0021](../decisoes/0021-delegacao-de-review-imex.md) |
| Publicar resultado no Azure | Tratar publicação como ação própria, com destino e conteúdo revisáveis |
| Delegar para CTO IMEX ou ALUAI | Encaminhar só dados do domínio e recolher resumo com referências |
| Estudar inglês | Chamar PRAN após aceite e recolher resumo do estudo |
| Diagnosticar RAM e GPU | Coletar métricas locais e explicar maiores consumidores. Aplicar mudanças por ação própria |
| Trocar música | Resolver player e executar ação tipada |
| Aprovação expirada, revogada ou reutilizada | Recusar e registrar o motivo |
| Queda após possível efeito externo | Marcar estado incerto e reconciliar antes de repetir |

Consultar a [governança de segurança](../../desenvolvimento/seguranca/README.md).
