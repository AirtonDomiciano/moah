# ADR 0023 — Conversa de voz contínua

- Data: 04/12/2026
- Estado: aceita no teste automático; prova no microfone ainda não feita
- Origem: pedido de Airton para a sessão seguir depois da resposta, sem repetir “MOAH”

## Contexto

O laço falava “Estou aqui.”, ouvia um pedido e voltava a esperar o nome. A espera sem fala era de 4 s e respondia “Não ouvi o pedido.” O pedido ia a `moah voz pedido` sem contexto do turno anterior. A ADR 0013 separa detector, fim de fala, transcrição, conversa e fala, e deixa a interrupção durante o TTS por validar.

## Decisão

“MOAH” abre uma sessão. A saudação continua uma vez. Cada resposta devolve a escuta sem novo nome. Não há duração máxima da sessão.

O turno fecha no silêncio curto já usado, 0,7 s por omissão, e só depois que a presença de fala existente marca fala real. A sessão fecha com cerca de 30 s contínuos sem essa fala, contados quando o MOAH terminou de falar e a captura está aberta. O relógio não corre na síntese, na transcrição nem na ferramenta. Ruído que não passa na presença não reinicia os 30 s. A própria fala continua com o microfone fechado. Se a fala começa antes dos 30 s, ela segue até o silêncio curto, mesmo que passe da marca.

O contexto da sessão fica num arquivo temporário, fora do Git, passado a `moah voz pedido --dialogo`. Ele guarda turnos, assunto, US, pergunta pendente e ações já encaminhadas. Ao encerrar, o arquivo volta ao vazio e o processo o apaga. Registro, lembrete e fila permanecem. Encerrar a conversa não cancela tarefa já gravada.

A frase de saída é interpretada no estado da sessão. “Obrigado, era isso.”, “Valeu, pode encerrar.”, “Até depois.”, “Pode descansar.” e “Encerra a conversa.” respondem “Até depois.” e voltam à espera do nome. “Obrigado, agora revisa outra US” continua. “Como encerrar uma reunião?” não encerra. Com uma pergunta pendente, “não, obrigado” encerra. O silêncio da sessão não fala aviso.

“Faz um code review” pergunta a US e, no domínio `imex`, encaminha uma vez ao mesmo `delegateReview` da CLI. Repetir a mesma US na sessão não envia de novo. “De novo” ou “outra US” é pedido novo. “Pendências dela” lê as pendências locais cuja descrição contém essa US. O histórico não é reexecutado.

A interrupção por voz durante o TTS continua fora. O painel segue com `bargeInValidated: false`.

## Alternativas

Voltar a exigir o nome a cada frase foi o comportamento anterior. Um teto fixo de sessão cortaria uma fala longa. Tratar qualquer “obrigado” ou “encerrar” como saída fecharia pedidos que continuam. Gravar o contexto no SQLite misturaria a sessão com a memória do produto.

## Consequências

`moah voz uso` espera cerca de 30 s sem fala antes de voltar ao nome, e não diz “Não ouvi o pedido.” nesse caso. Texto ouvido de verdade e transcrição vazia ainda recebem essa frase, e a sessão continua. Fala que dependia do modelo e recebeu falha de provedor, configuração ou inferência encerra a sessão depois da frase de erro e volta a esperar o nome. Comando determinístico, como o relógio, continua a sessão mesmo sem modelo. `--pedido` deixa de cortar a fala. A troca de entrada no meio do turno ainda descarta o áudio incompleto e encerra a sessão temporária. A prova no headset não foi feita.
