# MOAH-050 — Diálogo de voz e delegação de análises

Capítulo encerrado em 14/12/2026 na branch `voice-ultron-for-moah`. O pedido direto de Airton teve o título “MOAH — Estabilização definitiva do motor de diálogo por voz”, com 14 seções. A versão recebida tem SHA-256 `1db9583042587ae9c5549134468b4dbc5256866c0708c39b7e0a5684546dd00b`. O anexo não tinha commit próprio. MOAH-050 identifica o registro local em [ideias](../../ideias.md).

A análise partiu de `6a26fc0`. Os commits `500a970` e `b02e9a6` já guardavam a primeira etapa quando a tarefa foi retomada. O checkout de observabilidade ficou separado da branch de voz. Após a limpeza do diretório temporário, o trabalho ainda sem commit foi recomposto pelas edições desta sessão, recompilado e testado de novo.

| Commit | Entrega |
| --- | --- |
| `4d59a8b` | Transporte e métricas de áudio |
| `9c991f7` | Entidades de US, negação e completude |
| `e76c78a` | Intenção estruturada e verificação semântica |
| `7457235` | Um despacho de análise, validação de proposta, isolamento e modo sem provedor |
| `1a89fff` | Disponibilidade da CLI com workspace ausente |
| `a538015` | Capacidade IMEX, alvos e pendências |
| `f7fb863` | Avaliação de sessão persistida com oito turnos |

Fechamento com Node 22.23.3, typecheck, compilação, verificação arquitetural, 3 testes de arquitetura e 279 de comportamento aprovados. Passaram os testes Python da ponte de diagnóstico e da sessão sem microfone. O Qwen local passou nos 68 cenários e na conversa adicional de oito turnos.

O [diagnóstico detalhado](../../docs/diagnosticos/voice-ultron-estabilizacao.md) contém as decisões, a revisão do rebase, a comparação com OpenUltron, os comandos e os limites. O [registro de latência](../../docs/diagnosticos/voice-ultron-qwen.json) contém somente métricas e rótulos sintéticos. Nenhum review ou compromisso real foi solicitado. Prova acústica, credenciais e workspace do executor permanecem fora desta validação.
