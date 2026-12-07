# Execução — conversa de voz contínua

- Data e fuso: 04/12/2026, America/Sao_Paulo
- Responsável/ferramenta: Cursor, no repositório MOAH
- Prompt: pedido desta conversa, sem arquivo em `cursror-dev/`
- Commit do prompt: base `2d9b841`; a implementação ainda não tem commit
- Execução anterior relacionada: [2026-12-03-003](2026-12-03-003-entrada-padrao.md)
- Estado: parcial
- Escopo solicitado: sessão de voz contínua depois de “MOAH”, com contexto entre turnos, espera de cerca de 30 s e despedida explícita

## Ambiente sanitizado

Debian. Os testes de áudio usaram o Python de `~/.local/share/moah/voz/runtime.json`: `/home/airtondev/hey_pran_work/hey_pran_env/bin/python`. Nenhum microfone nem alto-falante foi aberto. O review de US usou executor simulado. Nenhum prompt foi enviado ao Cursor Agent.

## Resultado

O nome MOAH abre a sessão. A resposta volta a ouvir sem novo nome. O turno fecha no silêncio de 0,7 s depois da presença de fala. Cerca de 30 s sem fala do usuário, só na espera, voltam ao nome sem aviso. Fala que começa antes desse prazo segue até o silêncio curto. Síntese, transcrição e ferramenta não entram na conta. Ruído sem presença de fala não prolonga a sessão.

O contexto temporário vai em `--dialogo`, fora do Git, e é esvaziado ao encerrar. “Obrigado, era isso.” e as outras despedidas pedidas respondem “Até depois.”. “Obrigado, agora revisa outra US” continua. “Como encerrar uma reunião?” não encerra. “não, obrigado” encerra quando há pergunta pendente. A mesma US não gera outro review. “Pendências dela” lê as pendências locais que citam a US. Encerrar a conversa não cancela o lembrete já gravado. O review real continua só no domínio `imex`, pelo mesmo encaminhamento da CLI.

A interrupção durante a fala do MOAH não foi implementada. O microfone segue fechado na síntese.

## Arquivos e decisões

`src/application/voice-dialogue.ts`, `src/application/voice-session.ts`, `src/cli/voz.ts`, `scripts/voz/turno_pedido.py`, `scripts/voz/pedido_cli.py`, `scripts/voz/escutar.py`. Decisão: [ADR 0023](../../docs/arquitetura/decisoes/0023-conversa-de-voz-continua.md). Registro: [MOAH-046](../../ideias.md).

## Validação

- `npm test` saiu 0: 153 testes, 0 falhas. Inclui o diálogo, a sessão simulada e o turno falado sem microfone.
- `/home/airtondev/hey_pran_work/hey_pran_env/bin/python scripts/voz/janela_pedido.py` imprimiu `ok`.
- O mesmo Python em `scripts/voz/test_sessao_conversa.py` imprimiu `ok`.
- O mesmo Python em `scripts/voz/test_turno_escuta.py` imprimiu `ok`.

Nenhum desses comandos abre o microfone.

## Limitações e próximo passo

Não houve prova no headset. A frase “pendências dela” consulta o registro local, não uma lista de tarefas da US no Azure. Fora do domínio `imex`, o review não é enviado. Próximo passo no Debian:

```bash
npm run moah -- voz uso --dominio imex
```

Falar “MOAH, faz um code review.”, o número, as pendências e “Obrigado, era isso.”. Conferir uma pausa curta, os 30 s sem fala e uma nova ativação sem o contexto anterior.

## Referência da implementação

Commit pendente.
