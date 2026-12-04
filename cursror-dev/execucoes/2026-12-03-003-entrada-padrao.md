# Execução — entrada padrão do PipeWire

- Data e fuso: 03/12/2026, America/Sao_Paulo
- Responsável/ferramenta: Cursor, no repositório MOAH
- Prompt: pedido desta conversa, sem arquivo em `cursror-dev/`
- Commit do prompt: base `5f19eda`; a implementação ainda não tem commit
- Execução anterior relacionada: [2026-11-25-004](2026-11-25-004-uso-diario.md)
- Estado: parcial
- Escopo solicitado: seleção automática do microfone pela entrada padrão do Debian/PipeWire, com escolha explícita preservada

## Ambiente sanitizado

Debian. `pw-dump` respondeu e a metadata `default` traz `default.audio.source` com `name`. A simulação não usou esse grafo real. Modelos e limiares não foram alterados. Nenhum microfone foi aberto por este capítulo.

## Resultado

Sem `--microfone`, o laço segue `default.audio.source` e captura pelo `node.name`. Troca, queda e volta são anunciadas. Sem entrada, o processo espera. `--microfone jbl` e `--microfone camera` não caem na outra entrada. Há uma captura por vez. A troca limpa buffer e detector e descarta candidato ou pedido incompleto. A saudação e a resposta continuam com o microfone fechado. A fala segue `voz.saida` ou o sink padrão.

A prova no Debian com JBL e webcam não foi executada.

## Arquivos e decisões

`scripts/voz/entrada_pipewire.py`, `scripts/voz/escutar.py`, `scripts/voz/turno_pedido.py`, `scripts/voz/ativacao_detector.py`, `scripts/voz/coletar.py`, `src/cli/voz.ts`, `src/infrastructure/audio-probe.ts`. Decisão: [ADR 0022](../../docs/arquitetura/decisoes/0022-entrada-padrao-do-pipewire.md). Registro: [MOAH-045](../../ideias.md).

## Validação

- `python3 scripts/voz/test_entrada_pipewire.py` saiu 0 e imprimiu `ok`. Não abre microfone.
- `npm test` saiu 0: 147 testes, 0 falhas. Inclui o turno simulado e a recusa de `--microfone usb` antes da captura.

## Limitações e próximo passo

A simulação não mede o headset. Próximo passo no Debian: `npm run moah -- voz uso`, mudar a entrada padrão ou desconectar o dispositivo e ler `entrada=`. A prova nomeada continua `npm run moah -- voz hardware --habilitar sim --microfone jbl` e `--microfone camera`. O alvo da fala ainda é resolvido no início do comando para o `pw-play`; ele não é gravado na configuração.

## Referência da implementação

Commit pendente.
