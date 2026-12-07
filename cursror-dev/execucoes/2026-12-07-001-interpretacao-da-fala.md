# Execução — interpretação da fala incerta

- Data e fuso: 07/12/2026, America/Sao_Paulo
- Responsável/ferramenta: Cursor, no repositório MOAH
- Prompt: pedido desta conversa, sem arquivo em `cursror-dev/`
- Commit do prompt: base `7214c0a`; a implementação ainda não tem commit
- Execução anterior relacionada: [2026-12-04-001](2026-12-04-001-conversa-continua.md)
- Estado: parcial
- Escopo solicitado: entender transcrição imperfeita pelo contexto da conversa, confirmar quando a leitura for provável e executar o review só depois disso

## Ambiente sanitizado

Debian. `npm test` usou o TypeScript do repositório e executor de review simulado. Nenhum microfone foi aberto. Nenhum prompt de review foi enviado ao Cursor Agent.

## Resultado

“Faça o review da US 32265” encaminha sem pergunta extra e sem consultar o modelo. “Moa, Fisqua de review da US32265.”, “Xispa o review da US 41002” e “feska o reviu da US 1008” perguntam “Airton, você quer que eu faça o code review da US …?” e não chamam o executor. “Isso.”, “sim” e “pode fazer” confirmam a proposta guardada na sessão. “Não, é a 32266.” encaminha a US corrigida. “Não” responde “Tudo bem.”. “Talvez” repete a pergunta. “Que horas são?” abandona a proposta e responde o relógio. “Fisqua da US 32265”, sem a palavra review, pergunta o que Airton quer com essa US.

O simulador, ou o provedor já configurado, devolve só JSON. Intenção fora de `review_us`, US que não está na fala nem na sessão apontada, e texto explicativo não entram na fala e não disparam o review. A delegação continua a mesma da CLI.

## Arquivos e decisões

`src/domain/speech-text.ts`, `src/application/utterance-interpretation.ts`, `src/application/voice-dialogue.ts`, `src/infrastructure/llm/simulator.ts`. Decisão: [ADR 0024](../../docs/arquitetura/decisoes/0024-interpretacao-da-fala.md). Registro: [MOAH-047](../../ideias.md).

## Validação

- `npm test` saiu 0: 156 testes, 0 falhas. Inclui as variações de transcrição, a confirmação, a correção, a recusa, a resposta ambígua e a mudança de assunto.

## Limitações e próximo passo

Não houve prova no headset. O simulador cobre review com palavra fora do vocabulário; um modelo externo pode propor o mesmo JSON e continua sujeito à mesma validação. Fora do domínio `imex`, o review confirmado não é enviado. Próximo passo no Debian, com o laço aberto:

```bash
npm run moah -- voz uso --dominio imex
```

Fale “Moa, fisqua de review da US32265.”, responda “isso” e confira se a delegação só começa depois da confirmação.
