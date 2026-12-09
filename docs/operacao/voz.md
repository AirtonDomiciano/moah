# Voz por ativação do nome

A escuta fica desligada até uma habilitação explícita. Depois disso, o laço aguarda o nome, responde e volta a esperar, sem um botão para cada pergunta. O painel mostra o estado e oferece desligar a escuta, o que libera o microfone e não volta a ouvir sozinho.

Nesta entrega o arquivo ONNX existe fora do Git, mas a palavra falada por Airton não foi confirmada. `moah voz microfone` continua recusado. A escuta nomeada exige `--habilitar sim` e usa o modelo experimental.

```bash
moah voz estado
moah voz simular --roteiro /caminho/roteiro.json
moah voz hardware --habilitar sim --microfone jbl
moah voz uso
moah voz escutar --habilitar sim --microfone jbl
moah voz validar
```

## Uso diário — 25/11/2026

`moah voz uso` abre o laço que Airton já usou no JBL, sem repetir as flags e sem o diagnóstico por segundo. O detector continua em 0,5. O verificador continua o arquivo atual, em modo teste, limiar 0,95. Isso não marca `validado` e não troca o modelo pelo candidato 05. Sem `--microfone`, a captura segue a entrada padrão do PipeWire. `--microfone jbl` e `--microfone camera` continuam sendo a escolha explícita. Treino e calibração ficam de fora deste comando.

```bash
npm run moah -- voz uso
npm run moah -- voz uso --dominio imex
npm run moah -- voz uso --microfone jbl
npm run moah -- voz uso --microfone camera
```

## Entrada do microfone — 03/12/2026

Sem `--microfone`, `moah voz uso` e `moah voz escutar` usam a entrada padrão do PipeWire, a metadata `default.audio.source`. O `pw-record` recebe o `node.name`. O id numérico do `wpctl` não entra na configuração nem no alvo da captura. Um nó `*.monitor` não é microfone: se a padrão for um monitor, o laço espera uma entrada real.

O console mostra `entrada=<descrição> node=<nome estável> modo=padrao`. Troca da padrão, queda e volta do dispositivo aparecem nessa linha. Sem nenhuma entrada, o processo permanece aberto e retoma quando uma entrada existir. Não encerra o MOAH por isso.

`--microfone jbl` permanece no JBL Quantum 360. `--microfone camera` permanece na REDRAGON Live Camera Analog. Se a escolha não está no grafo, a linha é `entrada=ausente modo=explicita` e a escuta não passa sozinha para a outra entrada.

No meio da espera, do candidato ou do pedido, a troca fecha a captura atual antes de abrir a próxima. Há uma captura por vez. O buffer e o estado do detector são limpos. Candidato ou pedido incompleto é descartado, com `candidato descartado` ou `pedido descartado` e o motivo. A saudação e a resposta continuam com o microfone fechado, para a própria fala não reativar o laço. Modelos e limiares não mudam neste capítulo. A fala segue `voz.saida` ou o sink padrão do PipeWire, não o microfone da captura.

A simulação não abre microfone, não fala no JBL e não usa a webcam:

```bash
python3 scripts/voz/test_entrada_pipewire.py
```

O comando sai `ok`. Ele percorre seleção da padrão, troca, desconexão, reconexão, ausência, escolha explícita indisponível e uma captura por vez, com inventários sintéticos de `pw-dump`.

No Debian, com o laço aberto, a prova manual é mudar a entrada padrão no desktop ou desligar o dispositivo e ler a linha `entrada=`. A prova nomeada continua separada:

```bash
npm run moah -- voz hardware --habilitar sim --microfone jbl
npm run moah -- voz hardware --habilitar sim --microfone camera
```

Essa prova de hardware ainda não foi repetida depois desta mudança. O relato do JBL de 23/11 permanece o do caminho anterior.

Sem `--dominio`, o laço continua no domínio `pessoal`. `--dominio imex` usa a conta e o calendário desse domínio. O pedido de texto correspondente é `moah voz pedido --dominio imex --texto "quais são minhas reuniões hoje"`.

O console desse comando mostra uma linha de arranque e, por turno, `estado=`, `pedido=`, `resultado=` e `erro=` quando houver falha. `Ctrl+C` fecha captura, síntese e transcrição. Se uma etapa do laço quebrar, o microfone é liberado, a linha `erro=` aparece e a escuta volta a aguardar. Uma chamada rejeitada não é erro: o estado volta a `aguardando` sem saudação.

Fale o nome, espere “Estou aqui.” e diga o pedido. Depois da resposta o MOAH continua ouvindo, sem um novo “MOAH”, até você se despedir ou ficar cerca de 30 segundos sem falar. Exemplos que a CLI já resolve, sem modelo de linguagem:

- “Quais são minhas reuniões hoje?” e “quais são minhas reuniões amanhã?” — leem a agenda Google do domínio do pedido, no fuso configurado. A lista percorre as páginas da API. Horário e dia inteiro entram na fala. Agenda vazia diz que não há reuniões. Rede, falta de autorização e Calendar API desativada têm falas diferentes. Sem a conta desse domínio, a fala continua a de conta desconectada. `moah conta google estado` mostra o endereço vinculado a `imex`. `moah conta google conectar --dominio imex` reutiliza o cliente OAuth já configurado e abre o navegador para escolher a conta. Os tokens ficam fora do Git, um arquivo por domínio. A conta pessoal ainda não conecta por esse comando. O escopo da agenda continua só leitura.
- “Que horas são?” — relógio local.
- “Resume a última reunião.”, “o que ficou decidido na daily de hoje?”, “quais tarefas ficaram comigo?”, “quem ficou responsável por cada ação?” e “onde falaram sobre esse problema?” — leem o Yogurt local, só com `moah yogurt habilitar`. A fala é curta. Durante uma gravação de teste no mesmo headset, deixe este laço fechado. Detalhe: [yogurt](yogurt.md).
- “Me lembra de beber água daqui a dois minutos.” — grava o lembrete na fila do domínio e avisa que ele é falado com o MOAH aberto. Com o computador desligado, não há aviso. Sem “daqui a N minutos”, não agenda. “Me lembro de …” sem esse prazo fica em silêncio.
- “Lembrete de água daqui a 30 segundos.” — lembrete único. “Lembrete de água a cada 30 segundos.” — repete com `voz uso` aberto nesse domínio, um aviso por vez, sem recuperar atrasos. “Cancelar o lembrete de água.” encerra o pendente. Sem prazo, o pedido fica incompleto e não usa a frase de criação indisponível.
- “Onde paramos?” — lê o checkpoint do domínio da sessão. “Onde paramos no Ledger?” restringe ao projeto. A fala traz o resumo e o próximo passo.
- “Como está meu dia?” — no domínio da sessão, lê a agenda de hoje, as pendências e o último checkpoint, e diz o projeto desse checkpoint. A fala usa só o que cada consulta devolveu. Agenda vazia, pendência ausente e checkpoint ausente têm frase própria. Se a agenda falha, a fala diz que ela ficou indisponível e continua com os registros locais. A mistura de pendência, resumo e checkpoint continua recusada. A voz do laço continua a Faber já configurada.
- Avisos de reunião no domínio `imex` — ao abrir `moah voz uso --dominio imex`, o MOAH lê os eventos desse dia no fuso configurado e repete a consulta de hora em hora enquanto o laço está aberto. O cache fica em `$MOAH_DATA_DIR/agenda/imex-AAAA-MM-DD.json`, fora do Git. A fala usa a fila local, no mesmo intervalo em que o lembrete espera a ativação. A frase é “Airton, sua reunião Daily começa daqui a 10 minutos.”, com o título e o tempo que ainda faltam. O padrão é 10 minutos e 2 minutos. Dia inteiro fica de fora. Cada ocorrência de uma recorrência tem o próprio aviso. Se a consulta encontra a reunião faltando menos de 10 minutos, sai um aviso com o tempo real e o de 2 minutos continua se esse instante ainda está no futuro. Reunião já começada não é anunciada. Captura, saudação e resposta seguem até o fim; na volta, o tempo é recalculado e o aviso que já não serve é descartado. Na virada do dia o cache anterior sai. Se a rede falha, o último cache válido daquele dia permanece e o console mostra `agenda=desatualizada` uma vez por episódio, sem fala de erro. `agenda.avisos.habilitado` desliga os avisos. `agenda.avisos.antecedenciasMinutos` troca os prazos. Uma mudança feita no Google entre duas consultas pode passar despercebida. Com o laço fechado ou o computador desligado, não há fala. O laço `pessoal` não faz esta consulta.

“Me lembra de beber água daqui a dois minutos.” confirma o cadastro na hora. O registro fica na fila `jobs` e sobrevive ao encerramento do processo, no domínio em que foi criado. O vencimento é anunciado só com `voz uso` aberto nesse domínio, na espera da próxima ativação, com o microfone fechado, na voz configurada. Se o prazo vence durante a saudação, a captura, a transcrição, a execução ou a resposta, o aviso espera o turno terminar. A fila é lida de novo antes da fala: alteração ou cancelamento descarta a frase antiga. A própria fala não é um comando. A entrega só fica registrada quando a reprodução termina; falha de áudio grava `erro=` e mantém o lembrete sem entrega. Fechar o `voz uso` antes do prazo adia o anúncio até o laço desse domínio estar aberto de novo. Se o prazo passou com o processo parado, a reabertura anuncia esse vencido uma vez. No recorrente, essa fala não repete os ciclos perdidos: o próximo disparo conta a partir da retomada. Com o computador desligado não há aviso. O worker `servico processar` não conclui esse tipo. Pedido fora desses casos ouve que o comando ainda não está disponível. O modo produção continua recusado enquanto `validado` for falso. O diagnóstico detalhado continua no comando longo com `--diagnostico sim`. [MOAH-040](../../ideias.md#moah-040--acompanhar-relato-de-fala-duplicada) segue em observação: se a fala sair duplicada, anotar as duas frases e o `estado=` da mesma tentativa.

## Comparar a voz falada — 25/11/2026

O laço lê `voz.sintese` em `config.json`. Airton gravou `faber`. Saudação, resposta do pedido e o aviso falado do lembrete usam essa voz. Se o Piper falhar, a frase sai no espeak e o console mostra `erro=`. Ativação, captura e transcrição não mudam. O comando `moah voz ouvir --voz espeak` continua na voz antiga.

`moah voz ouvir` só reproduz três frases nesse mesmo alto-falante. Não abre o microfone.

```bash
npm run moah -- voz ouvir --voz espeak
npm run moah -- voz ouvir --voz faber
npm run moah -- voz ouvir --voz cadu
npm run moah -- voz ouvir --voz jeff
npm run moah -- voz ouvir --voz edresson
npm run moah -- voz ouvir --voz tugao
```

As frases são “Estou aqui, Airton.”, “São dezessete horas e doze minutos.” e “Airton, está na hora de beber água.”

Em 25/11 Airton escolheu a Faber como voz do laço. O catálogo oficial do Piper tem cinco vozes em português, e só essas. Faber, Cadu e Jeff são médias `pt_BR`, 63 221 984 bytes, conjunto CC0. Edresson é `pt_BR` de qualidade baixa, 16 kHz, conjunto [TTS-Portuguese-Corpus](https://github.com/Edresson/TTS-Portuguese-Corpus) em CC BY 4.0. Tugão é português de Portugal, médio, CC0; no comando o nome é `tugao`. As fichas não registram o sexo do locutor. O motor é `piper-tts` 1.8.0, GPL-3.0-or-later, fora do Git.

## Primeiro fluxo falado — 22/11/2026

A escuta continua no `moah-experimental.onnx`, 16 kHz, mono, PCM 16 bits (`s16`), quadros de 1280 amostras. O limiar padrão é 0,5 e o VAD permanece desligado. Com `--diagnostico sim` a execução imprime o JSON `configuracao` (modelo, SHA-256, limiar, dispositivo, taxa, canais, formato e limites do pedido). Sem essa flag, a linha é `escuta limiar=… verificador=… limiar_verificador=…`. Não há treino automático.

O microfone fecha antes de “Estou aqui.” e antes da resposta. A amostra gravada durante a síntese não entra no pedido seguinte: a captura só reabre depois que a fala termina. A falha do modelo de linguagem fala o erro uma vez e volta a `aguardando`, sem reabrir `ouvindo` na mesma ativação. O pedido só começa depois que a saudação termina. A cauda anterior à saudação entra nesse áudio, mas pico alto sozinho não inicia o pedido: a contagem do silêncio só começa quando há presença de fala, o mesmo critério do clipe de confirmação. Uma pausa de 0,7 s depois dessa fala fecha o turno. A sessão não tem duração máxima. Cerca de 30 s contínuos sem fala do usuário, contados só enquanto o MOAH já terminou de falar e está ouvindo, voltam à espera do nome e não dizem “Não ouvi o pedido.” Fala que começa antes desses 30 s segue até a pausa de 0,7 s. Síntese, transcrição e ferramenta não entram nessa conta. Ruído que não passa na presença de fala não reinicia o prazo. O texto vai para `moah voz pedido`, com o contexto temporário da sessão. “Que horas são?”, “que hora é” e “me diz as horas” respondem o relógio local, sem LLM, e a sessão continua. Pedido que só o modelo atenderia, com o provedor ausente ou sem resposta, fala o erro correspondente e volta a esperar o nome. “Me lembro de …” sem prazo continua sem agendar e sem essa frase. Texto com fala e transcrição vazia fala “Não ouvi o pedido.” e a sessão continua. Falha de transcrição fala “Não consegui transcrever.” e a sessão continua. `Ctrl+C` fecha captura, síntese e transcrição.

## Conversa contínua — 04/12/2026

“MOAH” abre a sessão. A frase seguinte não precisa do nome, salvo depois de uma falha do modelo de linguagem: nesse caso a próxima fala exige o nome de novo. O arquivo temporário do turno guarda assunto, número de US, pergunta pendente e o que já foi encaminhado. Ele não entra no Git e é apagado ao encerrar. Lembrete, registro e review já disparados permanecem.

Despedidas: “Obrigado, era isso.”, “Valeu, pode encerrar.”, “Até depois.”, “Pode descansar.” e “Encerra a conversa.” O MOAH responde “Até depois.” e volta a esperar o nome. “Obrigado, agora revisa outra US” continua e pergunta a nova US. “Como encerrar uma reunião?” não encerra. Se havia uma pergunta pendente, “não, obrigado” encerra.

“Faz um code review” pergunta “Qual é a US?”. “Faça o review da US 32265” encaminha sem perguntar de novo. “Fisqua de review da US32265”, “Xispa o review da US 41002” e “feska o reviu da US 1008” não encaminham: a pergunta é “Airton, você quer que eu faça o code review da US …?”. “Sim”, “isso” e “pode fazer” confirmam. “Não, é a 32266” troca o número. “Não” responde “Tudo bem.”. “Talvez” repete a pergunta. Outro assunto, como “que horas são?”, cancela a proposta. No domínio `imex`, o número confirmado segue o mesmo encaminhamento de `moah review us`. A mesma US não é enviada de novo só porque ficou no histórico. “E depois veja as pendências dela.” lê as pendências locais que citam essa US. Fora de `imex`, o review não é enviado.

A interrupção enquanto o MOAH fala não está disponível: o microfone fica fechado durante a síntese. O teste automático não usa o microfone:

```bash
npm test
python3 scripts/voz/test_sessao_conversa.py
python3 scripts/voz/janela_pedido.py
```

O segundo comando precisa do Python do runtime de voz, o mesmo que já roda `test_turno_escuta.py`. No headset, com o laço aberto:

```bash
npm run moah -- voz uso --dominio imex
```

Fale “MOAH, faz um code review.”, responda o número, peça as pendências e encerre com “Obrigado, era isso.”. Uma pausa curta não deve derrubar a sessão. Cerca de 30 s sem falar devem voltar à espera do nome, sem aviso. Isso ainda não foi ouvido no JBL.

O diagnóstico não grava áudio. Uma linha por segundo, mais o evento de ativação:

```bash
npm run moah -- voz escutar --habilitar sim --microfone jbl --limiar 0.5 --diagnostico sim
```

O padrão `--arranque 1.7` só atrasa candidatos no **primeiro** segundo de cada espera; com microfone quieto o detector ainda chegou a ~**0,994** nesse trecho (22/11). Isso **não** elimina falsos após saudação ou em outras janelas. `--arranque 0` volta a medir desde o início. A escuta reinicia o fluxo interno do openWakeWord a cada volta (mitigação parcial, não aceite).

O fluxo **“que horas são?”** no **pedido** está comprovado na CLI e, no JBL de 09/11, com confirmação **STT**. Em 23/11 Airton rodou o laço **acústico em modo teste** no JBL e relatou que funcionou, depois dos ajustes de presença de fala e de captura do pedido. Isso não valida o verificador, não fecha a tabela de chamadas e não é o modo produção.

## Camadas de validação (não confundir)

| Camada | O que prova | Comando / artefato |
| --- | --- | --- |
| Automatizado | Turno escuta, buffer, cauda do pedido, presença de fala, mocks do verificador | `npm test`, `scripts/voz/test_turno_escuta.py`, `test_presenca_fala.py`, `test_confirmacao_acustica.py`, `test_pedido_preservado.py` |
| Entrada simulada | Seleção, troca, queda, volta e ausência de microfone, sem hardware | `python3 scripts/voz/test_entrada_pipewire.py` |
| Offline ONNX | Classificador 2º estágio nos WAV da sessão 03 | `scripts/voz/diagnosticar_verificador_03.py`, `correcao/diagnostico-verificador-sessao03.json` em `$MOAH_VOICE_DIR` |
| Headset | Detector + verificador + STT do pedido no laço real | 23/11: modo `teste` relatado como funcional por Airton; uma fala duplicada em aberto (MOAH-040). `producao` continua bloqueada com `validado: false` |

Em 23/11/2026 o offline ONNX mediu **6/8** tomadas ≥0,95 e **7/8** ≥0,80 na sessão 03 (não 8/8). O manifesto inicial `acertosSessao03: 0` significava **nenhum limiar com 8/8**, não pontuação zero. Detalhes: [2026-11-23-002](../../cursror-dev/execucoes/2026-11-23-002-verificador-diagnostico.md).

## Confirmação em dois estágios — 23/11/2026

1. **Detector** (`moah-experimental.onnx`, openWakeWord): candidato quando o score passa do `--limiar` (padrão 0,5).
2. **Verificador acústico** (classificador ONNX 16×96 sobre embeddings `AudioFeatures`, **não** é o mesmo ONNX do estágio 1): pontua o trecho montado em memória (~2,0 s antes + ~1,2 s depois do disparo) e confirma ou descarta sem falar.
3. Só após confirmação: “Estou aqui.”, captura do pedido, STT e `moah voz pedido`.

As pronúncias válidas são acústicas (“moa”, “moá”); o verificador não usa transcrição nem substring.

Antes de confirmar, o mesmo clipe passa por uma verificação de presença de fala (`scripts/voz/presenca_fala.py`). Sem fala o motivo é `sem_fala` e não há saudação, em qualquer modo. Com fala, `manual` continua em `modo_manual`, `teste` aplica o limiar sem marcar `validado`, e `producao` continua exigindo o manifesto validado. A transcrição não entra nessa decisão: no modo acústico ela só aparece na linha do candidato quando o worker já transcreveu um trecho com fala.

O pico impresso é o máximo do clipe inteiro, depois do deslocamento DC. O score do verificador é o máximo das janelas de 1,28 s desse clipe, com 1 s de silêncio na frente do fluxo. Não são a mesma janela. A presença de fala também olha o clipe inteiro: VAD Silero já instalado no ambiente da escuta (o `silero_vad.onnx` do openWakeWord não está no disco; o detector segue com `vad_threshold` 0) e a duração em que o RMS de 80 ms fica acima de 4× o piso do próprio trecho (percentil 20). Ruído estacionário não se destaca desse piso. Não há redução de ruído nem ganho automático.

| Modo `--confirmar-ativacao` | Comportamento |
| --- | --- |
| `nao` | Candidato do estágio 1 ativa direto (comportamento antigo sem confirmação). |
| `stt` | **Modo legado:** faster-whisper no trecho curto; aceite de grafia `Moa`/`MOAH` (comportamento da prova JBL de 09/11). |
| `acustico` | Segundo estágio acústico; confirma só se `correcao/verificador.json` tiver `validado: true` e `limiarOperacional` definido. |
| `sim` | `acustico` se o manifesto estiver validado; senão **reverte para STT** (compatibilidade). |

Estado atual do manifesto (máquina local, fora do Git): `validado: false`, `limiarOperacional: null`, `limiarCalibrado: 0,8` (melhor **parcial** 7/8). **Não** usar 0,95 como limiar operacional até revisão humana e 8/8.

| Modo `--modo-verificador` | Comportamento |
| --- | --- |
| `producao` (padrão) | Confirma acústico só com `validado: true` e `limiarOperacional` no manifesto; sem validação, rejeita com `modelo_nao_validado` (ainda registra scores no diagnóstico). |
| `manual` | Registra o candidato e **nunca** fala “Estou aqui.” Sem fala o motivo é `sem_fala`; com fala, `modo_manual`. |
| `teste` | Com `--confirmar-ativacao acustico` e manifesto **não** validado: aplica o limiar (`--limiar-verificador` ou `limiarCalibrado`) e executa o fluxo completo (saudação → pedido). **Não** altera `validado` no manifesto nem substitui produção. |

Escuta com diagnóstico no headset (manual — sem saudação):

```bash
npm run moah -- voz escutar --habilitar sim --microfone jbl --confirmar-ativacao acustico --modo-verificador manual --diagnostico sim
```

Laço acústico no headset com modelo ainda não validado. Foi o comando do relato de 23/11:

```bash
npm run moah -- voz escutar --habilitar sim --microfone jbl --confirmar-ativacao acustico --modo-verificador teste --limiar-verificador 0.95 --diagnostico sim
```

Airton informou que esse teste funcionou após a presença de fala e a captura do pedido. Houve uma fala duplicada, registrada como MOAH-040 para ver se volta a ocorrer. O capítulo não investiga nem corrige essa duplicação. O manifesto não foi editado: `validado` continua `false`. O limiar 0,95 desse comando é só do modo teste.

Pedido falado junto (“moá, que horas são?”): a cauda começa no fim da janela vencedora do verificador. O laço que a utiliza foi o do relato acima; as variantes (cauda sem pedido, chamada e pedido no mesmo fôlego) não foram tabuladas uma a uma no headset.

### Arquivos relevantes (repositório)

| Caminho | Função |
| --- | --- |
| `scripts/voz/escutar.py` | Laço detector → presença de fala → verificador → pedido |
| `scripts/voz/presenca_fala.py` | VAD e energia do clipe antes da confirmação |
| `scripts/voz/verificador_acustico.py` | ONNX do 2º estágio + manifesto |
| `scripts/voz/oww_janela.py` | Embeddings e pontuação por janela |
| `scripts/voz/buffer_circular.py` | Trecho de confirmação em memória |
| `scripts/voz/calibrar_verificador.py` | Varredura de limiar na sessão 03 |
| `scripts/voz/diagnosticar_verificador_03.py` | Relatório por tomada |
| `scripts/voz/treinar_verificador.py` | Encadeia `candidato.py treinar` + calibrar |
| `src/cli/voz.ts` | Flags `--confirmar-ativacao`, `--modo-verificador`, etc. |

### Identidade do verificador (offline conferido)

- `moah-verificador.onnx` = cópia de `moah-candidato-fundo.onnx` (SHA `749fb6fa…`), treinado por `scripts/voz/candidato.py` (sessões **01–02**).
- Estágio 1 continua `moah-experimental.onnx` (SHA `04fcd7bb…`), outro arquivo e outro papel.
- Equivalência treino/inferência: int16 16 kHz, pad 1 s, fluxo quadro 1280, janela 16×96, saída **sigmoid** (probabilidade). Inferência usa **máximo** no fluxo; alinhamento fixo [1 s, 3 s] diverge em algumas tomadas (não usar só esse alinhamento para calibrar).

Treino e calibração (fora do Git, em `$MOAH_VOICE_DIR`). O Python é o do `runtime.json`. Nenhum destes comandos lê a sessão 04. `--marcar-validado sim` só grava `validado: true` se a varredura achar um limiar com 8/8 na sessão 03; sem isso o manifesto permanece não validado. Não editar `verificador.json` à mão.

```bash
PY=$(jq -r .python ~/.local/share/moah/voz/runtime.json)

# Calibração atual. Lê só a sessão 03 aprovada e os negativos já usados no ajuste.
# Não promove. Hoje não há 8/8, então limiarOperacional continua null.
$PY scripts/voz/calibrar_verificador.py --saida ~/.local/share/moah/voz --recursos /home/airtondev/hey_pran_work

# Só depois de 8/8 na 03 e da revisão dos falsos desse mesmo conjunto:
$PY scripts/voz/treinar_verificador.py calibrar --marcar-validado sim --saida ~/.local/share/moah/voz --recursos /home/airtondev/hey_pran_work
```

O que a calibração lê, e só isso, para escolher o limiar:

| Papel | Onde | Uso |
| --- | --- | --- |
| Positivos do limiar | `coleta/sessoes/sessao-03/`, tomadas com `aprovadaAcusticamente` | Ajuste. Já tem 8 WAV. Não regravar e não tratar como prova final |
| Negativos do limiar | `avaliacao/gerado/{saudacao,parecidas,conversa}` e `avaliacao/reservados.txt` | Ajuste. Já pontuados. Não acrescentar aqui os clipes da prova final |
| Treino dos pesos | Sessões 01 e 02. A 05, se for gravada, só entra depois da revisão dos rótulos | Não escolhe limiar e não é a prova final |
| Prova final | Sessão 04 e os prefixos `prova-*` abaixo | O calibrador, o `validar` e o treino do candidato não leem esses arquivos |

`candidato.py` recusa treinar se a sessão 04 já tiver WAV. Em 23/11/2026 a coleta dessa sessão foi interrompida e deixou `tomada-01.wav` com 0,196 s. Em 25/11 esse fragmento foi preservado em `coleta/preservados/sessao-04-fragmento-20261123/` (SHA `8add2048…`) e saiu da pasta reservada. A trava continua: qualquer WAV de volta em `sessao-04` impede o treino. O fragmento, os backups `sessao-05-backup*` e os `prova-*` não entram em peso nem em limiar. A 04 só é gravada de novo depois que o limiar estiver congelado e não houver outro treino planejado. Um erro na 04 não autoriza baixar o limiar nem retreinar com esses mesmos arquivos.

Aceite para sair do modo teste: algum limiar da varredura (0,35 a 0,95, passo 0,05) acerta todas as tomadas aprovadas da sessão 03; entre esses, vale o de menos falsos nos negativos de ajuste; Airton revisa esses falsos; só então o comando com `--marcar-validado sim`. Sem 8/8, esse comando não liga `validado`.

Aceite da prova final, com o limiar já congelado e sem novo treino: na sessão 04, anotar quantas chamadas passam; nos `prova-*`, nenhuma chamada confirmada. O resultado não volta para `calibrar_verificador.py`.

Coleta da prova final, quando o limiar estiver congelado:

```bash
npm run moah -- voz coletar --iniciar sim --microfone jbl --sessao 04 --vezes 8 --segundos 4 --frase "moá" --ouvir sim
npm run moah -- voz coletar --iniciar sim --microfone jbl --prefixo prova-silencio --vezes 4 --segundos 4 --frase "silêncio, sem falar"
npm run moah -- voz coletar --iniciar sim --microfone jbl --prefixo prova-ruido --vezes 4 --segundos 4 --frase "ruído da sala, sem dizer o nome"
npm run moah -- voz coletar --iniciar sim --microfone jbl --prefixo prova-frase --vezes 4 --segundos 4 --frase "frase comum, sem o nome"
npm run moah -- voz coletar --iniciar sim --microfone jbl --prefixo prova-boa --vezes 4 --segundos 4 --frase "dizer boa em conversa, sem chamar o MOAH"
npm run moah -- voz coletar --iniciar sim --microfone jbl --prefixo prova-voz-moah --vezes 4 --segundos 4 --frase "tocar a voz do MOAH no alto-falante"
```

Na última, durante os 4 s, tocar no alto-falante do JBL uma fala que o MOAH já tenha produzido. Os WAV de `avaliacao/gerado/saudacao` não servem como essa prova: eles já entram no ajuste do limiar. Os `prova-*` ficam em `coleta/` e não são copiados para `avaliacao/gerado`, `reservados.txt` nem para a sessão 03.

Medir esses mesmos casos antes de gravar a 04, sem criar arquivo de ajuste, no modo manual:

```bash
npm run moah -- voz escutar --habilitar sim --microfone jbl \
  --confirmar-ativacao acustico --modo-verificador manual --diagnostico sim
```

Condições, uma de cada vez: chamada real; silêncio; ruído; frase comum; “boa” no meio da conversa; saída de voz do MOAH. Sem fala a linha traz `sem_fala`. Com fala, `modo_manual` e o score. Não há saudação. Isso não escolhe limiar e não marca `validado`.

Escuta em produção acústica (após `validado: true` no manifesto):

```bash
npm run moah -- voz escutar --habilitar sim --microfone jbl --confirmar-ativacao acustico --diagnostico sim
```

`--gravar-diagnostico sim` grava WAV só do trecho de confirmação (STT ou acústico), no máximo três por execução, fora do Git. Sem essa flag, nada é salvo.

`--salvar-wavs sim` grava em `diagnostico/wavs/` (fora do Git): `verificador/` (acústico), `confirmacao-stt/` (só modo `stt`), `pedido-stt/` (sempre após saudação). Reprocessar: [stt-captura-diagnostico.md](../desenvolvimento/stt-captura-diagnostico.md).

Divisão de dados: treino **01, 02 e as tomadas aprovadas da 05** (a pasta exata `sessao-05`; backups ficam de fora), calibração **03**, teste fechado **04**. O retreino também exige `coleta/neg-boa-*.wav`, `neg-sala-*.wav` e `neg-musica-*.wav`. Sem esses três prefixos o `candidato.py` para antes de ajustar peso. Em 25/11/2026 o treino gravou `moah-candidato-05.onnx` (SHA `168b9fc2…`) e não substituiu `moah-verificador.onnx`, `moah-experimental.onnx` nem `moah-candidato-fundo.onnx`. No isolado ele faz 8/8 na sessão 03; no pipeline com o detector em uso fica 7/8, e as parecidas pioram. Não foi promovido. Relatório: [2026-11-25-003](../../cursror-dev/execucoes/2026-11-25-003-candidato-05.md). `coletar.py` **recusa** sobrescrever pasta de sessão cheia; para uma tomada só use `--tomada N`.

Coleta nova (não mexe na sessão 01):

```bash
npm run moah -- voz coletar --iniciar sim --microfone jbl --sessao 05 --vezes 10 --segundos 4 --frase MOAH --ouvir sim
```

Sem microfone, o relógio e a recusa:

```bash
npm run moah -- voz pedido --dominio pessoal --texto "Que horas são?"
npm run moah -- voz pedido --dominio pessoal --texto "liga a luz"
```

### Roteiro para medir a ativação (headset)

Vinte chamadas, sem gravar. Anote por chamada: `diagnostico ativacao etapa=detector`, `diagnostico verificacao`, motivo de rejeição, se houve “Estou aqui.”.

1. **Reconhecida (acústica):** fase `confirmada` e saudação após verificador aceitar.
2. **Candidato rejeitado:** fase `verificando` e volta a `aguardando` com `motivoRejeicao`.
3. **Perdida:** maior score do detector abaixo do `limiar` com a palavra dita.
4. **Indevida:** candidato do detector sem chamada real (frequente hoje no estágio 1).

O laço em modo teste foi relatado como funcional no JBL em 23/11, com a ressalva MOAH-040. A tabela de vinte chamadas, o 8/8 da sessão 03 e a prova final da sessão 04 continuam abertos. O manifesto segue não validado.

```json
{
  "simulacao": true,
  "transcricao": "Onde paramos no Ledger?",
  "resposta": "Resposta sintética.",
  "passos": [
    { "habilitar": "disponivel" },
    { "amostra": { "origin": "microfone", "kind": "nome" } },
    { "playback": true },
    { "amostra": { "origin": "microfone", "kind": "fala" } },
    { "amostra": { "origin": "microfone", "kind": "fim" } }
  ]
}
```

## Componentes

| Peça | Contrato | Estado nesta máquina |
| --- | --- | --- |
| Detector do nome | ONNX local, contrato `WakeDetector` | Modelo fora do Git. A voz de Airton não foi confirmada |
| Fim de fala | limite de silêncio e duração máxima no laço | Testado com relógio injetado |
| Transcrição | faster-whisper `small` local, CPU int8, idioma `pt` | Pesos e venv em `$MOAH_VOICE_DIR/stt/`. O worker sobe no primeiro pedido. Se faltar modelo ou venv, a escuta avisa e volta a aguardar |
| Conversa | `moah voz pedido` → catálogo + política | Pedido resolve intenção e chama `governVoiceTool`. Leituras + `criar_lembrete_local` (módulo `application/reminders`, fila `jobs`). Sem prazo válido, “me lembro de …” não agenda |
| Fala | texto “Estou aqui.” e a resposta | O laço usa Piper Faber + pw-play. O espeak fica na comparação `moah voz ouvir --voz espeak`. Checkpoint: Texto + Próximo passo. Lembrete: confirmação e o aviso de que a fala sai com o MOAH aberto |
| Painel | `voicePanel` e `ui/src/voice-panel.ts` | Estado visível. React ainda não foi instalado nem aberto no navegador |

O buffer da solicitação tem tamanho limitado e é descartado ao fim do turno. Não há gravação de áudio ambiente. Durante a saudação e a resposta, amostras do microfone e do próprio assistente não reiniciam a ativação. “MOAH, pare”, quando é o pedido transcrito, encerra sem consultar o modelo. Enquanto o MOAH está falando, essa frase não interrompe: o controle visível “Parar resposta” faz isso. A interrupção por voz durante a fala fica pendente até um teste de eco com microfone e caixas reais.

## O que a fixture cobre

Reconhecimento rotulado de “MOAH”, ruído, música, silêncio depois da ativação, áudio marcado como do assistente, microfone indisponível, cancelamento, desligamento e detector com o modelo sem ser chamado. Isso não mede consumo de CPU nem confirma a palavra falada.

## Prova de hardware — 03/11/2026

`moah voz hardware --habilitar sim --microfone jbl` abre um dispositivo nomeado, grava cerca de um segundo, apaga o arquivo e só então toca “Estou aqui.”. Sem `--habilitar sim` o comando recusa antes de abrir o microfone. `moah voz microfone` continua recusado. O comando `escutar` usa o modelo treinado e também exige `--habilitar sim`; ele ainda não está confirmado.

A origem escolhida foi o microfone do JBL Quantum 360, id 62, porque a origem padrão do PipeWire era a câmera Redragon. A saudação saiu no alto-falante do mesmo headset, id 61, e não no HDMI que está como destino padrão. A captura devolveu 12942 quadros a 16 kHz e pico 540. O processo de gravação encerrou antes da fala. Depois do comando, `wpctl status` não mostrava `pw-record` nem `pw-play`. Os arquivos temporários foram apagados e não entraram no Git.

Esse pico não é a palavra “MOAH”. O Spotify tocava no HDMI durante a prova, então o nível pode incluir ruído da sala. A saudação não reativou um detector porque não havia detector aberto; o que ficou comprovado é que o microfone já estava fechado quando o áudio saiu.

## O que o PRAN permite reaproveitar

O projeto real está em `english-agent`, fora deste repositório. A detecção usa openWakeWord em ONNX, 16 kHz, mono, PCM 16 bits, quadros de 1280 amostras, em CPU. A transcrição e o diálogo usam outro caminho, hoje com serviço externo, e a síntese pode ser `espeak` ou outro provedor. O arquivo `hey_pran.onnx` reconhece outra frase e não foi usado como detector de “MOAH”. O treino local reaproveita o Piper em licença MIT, o código openWakeWord em Apache 2.0 e os negativos já presentes: características de fala em float16 no formato `(amostra, 16, 96)`, ruído e música em WAV 16 kHz mono PCM, e respostas de sala no mesmo formato. AudioSet e ACAV100M vêm de vídeo da internet e não têm licença única de redistribuição; a FMA é Creative Commons por faixa, sem um arquivo de licença nesta pasta; as respostas de sala também não trazem licença local. Nada disso foi copiado para o Git. O módulo 08 não foi implementado.

O `silero_vad.onnx` da release v0.5.1 do openWakeWord não foi baixado. A inferência usa `vad_threshold` 0, o mesmo caminho do PRAN, então o arquivo não era necessário. A licença de origem do Silero VAD é MIT.

## Treino

A saída fica em `MOAH_VOICE_DIR` ou em `~/.local/share/moah/voz`. A amostra de 8 clipes e 100 passos levou 19,8 s depois que os clipes já existiam. O maior processo chegou a cerca de 1,1 GB e a memória disponível permaneceu em cerca de 21 GB. A VRAM ficou na linha de base da área de trabalho, 977 MiB. Uma tentativa anterior, com 40 passos, falhou em 14,2 s porque o aquecimento da segunda sequência dividiu por zero. O treino completo, com 1000 clipes e 10000 passos, levou 434 s. O maior processo chegou a 2,6 GB, a memória disponível mínima foi 18,8 GB e a VRAM máxima foi 1004 MiB. O arquivo de 17 GB foi lido por fatias mapeadas, não carregado inteiro. O disco livre passou de 63,7 GB para 63,6 GB.

O modelo exportado por esse treino oficial responde cerca de 0,001 para positivos e negativos, inclusive quando as características gravadas no treino entram direto no ONNX. O máximo medido em oito positivos de treino foi 0,000995. A causa está no `auto_train`: `best_val_fp` começa em 1000, acima da meta 0,2, então as sequências seguintes dobram o peso dos negativos; os checkpoints usados na média são os do fim desse peso alto. O arquivo oficial ficou em `moah-oficial.onnx`, SHA-256 `aceabf3773d1008f6da6cd74c37728d06c37bc4be19bbf427f2d636c85599a85`.

A segunda passagem, só sobre características de fala, separou o recorte interno, mas música e ambiente não eram uma classe negativa: entravam só como fundo misturado aos clipes. Esse arquivo é o experimental, `moah-experimental.onnx` e também `moah.onnx`, SHA-256 `04fcd7bb45fffa4a82fdcb266fd9e795691ee53228195334d1ef6fbc6b587bdf`. Ele não é o detector em uso.

## Avaliação que não ajustou o modelo

| Grupo | Acima de 0,5 | Pico |
| --- | --- | --- |
| Saudação, inclusive “Estou aqui.” | 0 de 9 | 0,0005 |
| Frases de conversa | 0 de 12 | 0,0197 |
| Palavras parecidas | 3 de 28 | 0,9965 |
| Música reservada | 8 de 8 | 0,9988 |
| Ambiente reservado | 6 de 8 | 0,9987 |

No JBL, oito segundos de escuta sem a voz de Airton produziram um disparo em 0,80. A saudação tocou com o microfone já fechado e o processo voltou a esperar. Em outra prova, com o microfone aberto durante “Estou aqui.”, o pico foi 0,24 e não houve disparo. Ao encerrar, `wpctl` não mostrava captura. Em cinco segundos sem disparo, o processo ficou em cerca de 213 MB e a VRAM permaneceu em 985 MiB, porque o ONNX roda na CPU.

Essa tabela é do modelo experimental, medida com outro script. A comparação nova, no mesmo script dos dois modelos, contou 7 de 8 no ambiente. Não houve ajuste de limiar depois de nenhuma das duas.

## Correção — 03/11/2026

As oito tomadas originais em `coleta/` foram lidas e não foram regravadas. Cada arquivo ficou inteiro de um lado só: `moah-01` a `moah-05` no treino, `moah-06` a `moah-08` na avaliação. Nenhuma amostra de uma gravação de avaliação entrou no treino.

Todas estão a 16 kHz, mono, PCM 16 bits, entre 1,961 s e 1,982 s, sem amostra no teto. O microfone deixa um deslocamento contínuo de cerca de −145 a −148 em todas. Sem esse deslocamento, `moah-01` e `moah-02` ficam fracas, com RMS 139 e 107; as outras seis ficam entre 315 e 765. A janela usada pelo classificador é o último 1,28 s. `moah-01` tem mais energia antes dessa janela. `moah-06` e `moah-07`, que o modelo errou, têm fala dentro dela, com RMS 380 e 300. A falha dessas duas não é corte da gravação nem arquivo corrompido. O treino novo rotula 80 janelas de música e 80 de ambiente como negativo, fora dos 16 arquivos reservados, e usa o mesmo fluxo de 1280 amostras e a janela final de 16 embeddings de 96 que a execução consulta. Numa tomada de treino, o último quadro do fluxo e a janela entregue ao classificador deram o mesmo valor, 0,9989. O limiar permaneceu 0,5 e o VAD permaneceu desligado. A avaliação não voltou para o treino.

O modelo corrigido é `moah-corrigido.onnx`, SHA-256 `1bc31a0d8cd56bad3ed3414506b0aad11bc374239c452f04ea8ebdc7effedad6`. A escuta aponta para ele e continua sem confirmação.

| Grupo | Corrigido, acima de 0,5 | Pico | Experimental no mesmo limiar |
| --- | --- | --- | --- |
| Tomadas reais separadas | 1 de 3 (`moah-08`, 0,63; `moah-06` 0,05; `moah-07` 0,03) | 0,6349 | 2 de 3 (`moah-07` e `moah-08`; `moah-06` 0,02) |
| Palavras parecidas | 0 de 28 | 0,0041 | 23 de 28 |
| Saudação, inclusive “Estou aqui.” | 0 de 9 | 0,0218 | 0 de 9 |
| Frases de conversa | 0 de 12 | 0,0063 | 9 de 12 |
| Música reservada, 239,9 s | 1 de 8, 15 acionamentos/hora | 0,6092 | 8 de 8, 855/hora |
| Ambiente reservado, 80 s | 1 de 8, 45 acionamentos/hora | 0,8283 | 7 de 8, 405/hora |

As cinco tomadas usadas no treino passaram de 0,998. Isso mostra memória dessas cinco gravações, não uma voz nova. Subir o limiar não recupera `moah-06` nem `moah-07`, porque os dois ficam abaixo de 0,05, e apagaria o único acerto separado, que chegou a 0,63. O VAD não foi ligado.

Sessenta segundos de silêncio produziram um pico de 0,98 entre 1,52 s e 1,60 s, na entrada do fluxo, e depois o pico foi 0,0015. A taxa de 60 acionamentos/hora nesse minuto descreve esse arranque, não o silêncio contínuo.

A escuta voltou ao modelo experimental, `moah-experimental.onnx`. Os modelos corrigidos ficam ao lado e não são o detector em uso.

## Coleta por sessão

As oito tomadas já gravadas permanecem. A coleta nova entra em `coleta/sessoes/` e recusa a sessão se já houver arquivo. Cada sessão tem 4 segundos, com silêncio antes e depois da palavra, contagem visual e reprodução opcional. Um aviso de possível corte olha só o envelope; energia e silêncio não comprovam a palavra.

O papel de cada sessão foi marcado antes de existir áudio: 01 e 02 treinam, 03 valida, 04 é o teste fechado. São 36 tomadas. Os números já vistos, inclusive `moah-06` a `moah-08` e os clipes atuais de saudação, parecidas, música e ambiente, não serão o teste final do próximo modelo.

A sessão 01 já está em `coleta/sessoes/sessao-01/`, com dez tomadas de 3,80 s a 3,95 s, 16 kHz, mono, PCM 16 bits, sem saturação. O deslocamento do microfone continua perto de −143. Nenhuma borda alta em `tomada-01` a `tomada-07` nem em `tomada-10`. `tomada-08` fica com RMS 52 e o maior bloco de 50 ms em 80, nível baixo. `tomada-09` tem o maior bloco nos primeiros 0,05 s, possível corte no início. Esses avisos não dizem se a palavra está completa. Os arquivos não foram regravados.

A validação acústica é outra etapa, em TypeScript, e não importa PyTorch, não treina e não abre modelo. O comando lê as sessões 01, 02 e 03. A sessão 04 continua fechada: `moah voz validar --sessao 04` para antes de abrir a pasta. A duração esperada vem do manifesto, 4 s, com tolerância de 0,25 s por causa da parada da captura. Uma tomada de 2 s só passa quando a duração esperada é 2 s. O RMS 250, a borda de 150 ms e o teto de 16 bits continuam os mesmos da coleta. Aprovar o envelope não afirma que a palavra esteja completa nem que a fala seja “MOAH”.

```bash
npm run moah -- voz validar
```

Na leitura de 03/11/2026, as sessões 01 e 02 tinham dez tomadas e a 03 tinha duas das oito. Vinte passaram no envelope e duas da sessão 01 não: `tomada-08` ficou com o maior bloco de 50 ms em 80, e `tomada-09` teve atividade nos primeiros 150 ms. Nenhuma saturou. Os SHA-256 conferidos antes e depois são os mesmos. O ganho de captura não estava nos arquivos; Airton informou 85%. O manifesto guarda esse informe com valor medido vazio. O registro completo fica em `voz/correcao/validacao-acustica.json`, fora do Git.

Em 08/11/2026 a sessão 03 ficou completa com oito tomadas aprovadas no envelope. Nas sessões 01 e 02, 18 tomadas passaram e as mesmas duas da 01 continuam reprovadas. Airton conferiu de ouvido as aprovadas de 01 e 02. O script `scripts/voz/candidato.py` treinou `moah-candidato.onnx` só com essas 18, usando o quadro da fala, e manteve `moah-experimental.onnx` como detector em uso. Negativos de treino: “Estou aqui” via espeak, palavras parecidas e conversa geradas no treino, mais música/ambiente não reservados. Os WAV de `avaliacao/gerado` e a sessão 03 não entraram no treino. A sessão 04 não foi aberta.

A sessão 03 escolheu o limiar 0,95 (máximo de acertos, depois menos falsos). Comparação no mesmo conjunto negativo (416,25 s):

| Modelo | Limiar | Acertos sessão 03 | Saudação | Parecidas | Conversa | Música | Ambiente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Candidato | 0,95 | 8 de 8 | 9 de 9 | 27 de 28 | 12 de 12 | 2 de 8 | 4 de 8 |
| Experimental (em uso) | 0,95 | 5 de 8 | 0 de 9 | 18 de 28 | 8 de 12 | 8 de 8 | 2 de 8 |
| Experimental (em uso) | 0,5 | 7 de 8 | 0 de 9 | 23 de 28 | 9 de 12 | 8 de 8 | 7 de 8 |

O diagnóstico de 08/11/2026 mostrou que o treino só rotulava a janela final; o falso disparava numa janela intermediária. A correção seguinte extrai janelas com o mesmo pad/passo da escuta: positivos só quando a janela cobre a palavra; negativos de fala com intermediárias e transição; Piper em `treino/piper/`, separado de `avaliacao/gerado`. O candidato novo (`49ac8909…`, com `.pt`) manteve 8/8 na sessão 03 e, no limiar 0,95, reduziu falsos de fala de 48 para 7 frente a `f5d9784…` (saudação 9→0). Música/ambiente pioraram nesse candidato; ele não foi promovido. Experimental e sessão 04 intactos.

```bash
/home/airtondev/hey_pran_work/hey_pran_env/bin/python scripts/voz/candidato.py avaliar
```

No embedding, com a janela medida um segundo depois do pico, `moah-03` e `moah-04` ficam em cosseno 0,67. A saudação fica a 0,67 e 0,62. A distância entre a palavra e a saudação é da mesma ordem da distância entre duas falas da palavra. O último treino tinha muitas janelas de música e duas saudações negativas. Mais repetições iguais de “MOAH” não separam essas classes sozinhas. Num arquivo de 4 s, o quadro final pode ser só o silêncio; o treino das sessões usa o quadro da fala.

Isso não é o aceite. A sessão 04 continua reservada para o teste final. O STT offline entra no `escutar` após “Estou aqui.”; a conversa de leitura falada continua para a etapa seguinte.

## Tomadas originais — 03/11/2026

Os oito WAV foram medidos de novo e os hashes não mudaram. A coleta agora recusa um nome que já existe, em vez de gravar por cima. A divisão continua por arquivo inteiro: `moah-01` a `moah-05` no grupo de treino, `moah-06` a `moah-08` na avaliação. As variações foram geradas depois dessa divisão e só a partir de trechos completos do próprio grupo.

A regra, aplicada antes do treino, exige um trecho com RMS de 50 ms acima de 250, duração de pelo menos 0,40 s, começo depois de 0,08 s, fim pelo menos 0,08 s antes do final e silêncio nas duas bordas. Nenhuma tomada satura. `moah-01`, `moah-02` e `moah-05` não têm esse trecho. `moah-03` tem de 0,30 s a 1,20 s e `moah-04` de 0,90 s a 1,35 s. Na avaliação, `moah-06` e `moah-07` têm trecho completo; `moah-08` encosta energia nas bordas e não passou na regra.

O treino seguinte usou só as regiões completas de `moah-03` e `moah-04`, com ganho e deslocamento dentro da janela, mais clipes sintéticos. Música e ambiente não reservados, palavras parecidas, a saudação e os quadros de silêncio do arranque entraram como negativo. O arquivo anterior ficou em `moah-corrigido-v1.onnx`. O novo é `moah-corrigido.onnx`, SHA-256 `b55bd331aa7161b4252ed35253bb884fa79b896518f972f054d55be606d12c57`. Limiar 0,5, VAD desligado. A avaliação não voltou para o treino.

| Grupo | Novo corrigido | Pico |
| --- | --- | --- |
| Tomadas reais separadas | 2 de 3 (`moah-06` e `moah-08`; `moah-07` em 0,02) | 0,9993 |
| Música reservada, 239,9 s | 0 de 8, 0 acionamentos/hora | 0,172 |
| Ambiente reservado, 80 s | 0 de 8, 0 acionamentos/hora | 0,341 |
| Silêncio de 60 s | 0 acionamentos | 0,0011 |
| Saudação | 8 de 9 | 0,9993 |
| Palavras parecidas | 20 de 28 | 0,9992 |
| Frases de conversa | 8 de 12 | 0,9987 |

Música, ambiente e silêncio contínuo ficaram abaixo do limiar. A saudação e as palavras parecidas passaram a disparar. Subir o limiar não recupera `moah-07`. Duas tomadas reais completas não bastam para separar “MOAH” de outra fala. O modelo experimental não foi substituído.

A escuta, que não deve ser tratada como aceite, é:

```bash
npm run moah -- voz escutar --habilitar sim --microfone jbl
```

`Ctrl+C` encerra a captura.

## Avisos de reunião — 01/12/2026

O acompanhamento `moah reuniao acompanhar` fala a reunião da Imex sem esperar o nome. A resposta continua neste laço, depois de “MOAH”. “Já vou entrar” adia cinco minutos. “Já entrei” encerra os avisos da ocorrência e registra a participação. “Não vou participar hoje” e “encerra os avisos dessa reunião” também encerram só essa ocorrência. A própria fala do aviso pede o microfone ao detector para não virar uma nova ativação. O detalhe e o roteiro estão em [avisos de reunião](avisos-reuniao.md).

Decisão: [ADR 0013](../arquitetura/decisoes/0013-voz-por-nome.md).
