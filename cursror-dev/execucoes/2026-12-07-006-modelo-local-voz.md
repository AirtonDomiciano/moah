# Preparação do modelo e recuperação da conversa

Data: 07/12/2026. Pedido explícito de Airton: fazer o processo funcionar, priorizando a resposta repetida de indisponibilidade. Base: `e1ef329`, branch remota `refactor/arquitetura-modular`. A reorganização foi preservada; novos módulos seguem as responsabilidades atuais. Sem publicação remota nesta entrega.

## Causa e escopo

Airton forneceu o levantamento do Debian: config privado sem llm, nenhuma variável MOAH_LLM/OLLAMA, nenhum runtime/binário/processo/unidade/porta e nenhum peso local. Portanto não há modelo rodando: o simulador padrão é convertido em ausência de provedor na voz. A causa é instalação/configuração ausente. O levantamento é evidência fornecida por Airton; esta máquina de análise não acessou seu Debian.

Antes dessa confirmação, o código já permitia reproduzir o caminho: `resolveVoiceModel({}, {})` retorna provider nulo e categoria modelo_indisponivel. O parser determinístico não cobria “O que que você faz?”; a degradação encerrava a sessão e perdia a oportunidade de explicar o erro. Trocar só a frase não instalaria um modelo.

## Entrega concreta

1. `scripts/llm/preparar-local.sh`: instala pacote Linux NVIDIA oficial no usuário, verifica espaço/dependências/driver, prepara serviço de usuário só em loopback, contexto 4096 e uma inferência paralela, baixa `qwen3.5:9b`, compila e executa preparo/diagnóstico pelo MOAH. Não altera driver, /usr nem o projeto de ativação. A execução neste Debian está na seção seguinte. Download e serviço são ações do roteiro explícito, não efeitos automáticos de uma fala.
2. `bootstrap/voice-readiness.ts` e `infrastructure/llm/local-runtime.ts`: composição do diagnóstico, descoberta do modelo local instalado e gravação somente após teste pelo cliente e parser reais da voz. Preserva configurações existentes, backup privado, modo 0600 e conflito detectável. Variáveis de ambiente não são sobrescritas. Provedor configurado em outro endereço não é trocado silenciosamente.
3. `voz diagnostico`: leitura e inferência sintética sem capacidades executadas; distingue falta de modelo/configuração, conexão, timeout, autenticação, HTTP e contrato. Não expõe endpoint, corpo de erro, prompt ou credencial. `voz preparar` seleciona o candidato documentado ou nome explícito já instalado; não baixa pesos por conta própria.
4. `voz uso`: valida argumentos e modelo antes de iniciar a captura. `voz escutar` e provas acústicas especializadas continuam independentes para diagnóstico. Isso impede iniciar o perfil de conversa com um simulador que não pode conversar livremente.
5. Contrato JSON explícito no HTTP do diálogo. No Ollama de loopback na porta padrão, pede reasoning_effort=none para evitar depender de rastros de raciocínio, conforme compatibilidade oficial. Nenhuma garantia de latência sem medição real.
6. Falha em um turno preserva contexto e explica o limite; não é apresentada como ambiguidade da pergunta. O pedido seguinte tenta normalmente, sem retry automático de uma ação anterior. Recuperação limpa estado de falha. A pergunta sobre a mensagem recebe explicação. “O que que você faz?” tem resposta de capacidades também no fallback.
7. Corrigidos os dois achados anteriores de clima: negação não ativa a consulta determinística; a cidade recente da sessão tem prioridade sobre o padrão configurado.

## Verificação

Ambiente de teste: Node 22.23.0 para a execução; Node padrão do executor é 24.22.3. TypeScript/dependências existentes reutilizados. Para retirar o aviso experimental do proxy específico deste ambiente, o comando da suíte usou NODE_NO_WARNINGS=1. Não se ocultaram falhas de teste.

- Typecheck passou.
- Build passou.
- Verificação arquitetural e seus três testes passaram; nenhuma exceção adicionada às 55 legadas.
- Diálogo, preparo e clima: 32 testes focados passaram. Os HTTPs e respostas do modelo nesses testes são sintéticos; cobrem o log fornecido, configuração preservada/backup, ausência de motor/pesos, falhas classificadas, contrato rejeitado, ausência de efeito na sondagem, continuidade e recuperação.
- Suíte completa: 181 testes, 177 passaram e 4 falharam. São os testes de presença/turno/lembrete que acessam runtime privado de áudio ausente e o teste Yogurt que depende de socket Unix bloqueado com EPERM. Base e1ef329 em worktree isolado: 174 testes, 170 passaram e as mesmas quatro falharam.
- Ponte Python: `python scripts/voz/test_diagnostico_modelo.py` passou, com dois testes para falha visível sem flag, sucesso opcional e remoção de campos privados.
- `bash -n scripts/llm/preparar-local.sh` passou. Isso é validação sintática, não execução da instalação, systemd, download, GPU ou modelo real.
- `git diff --check` passou.

O parágrafo acima é a verificação da máquina que preparou o patch, sem Ollama. A instalação, a GPU e a conversa real deste Debian estão na seção “Execução no Debian”. O JBL e a câmera continuam sem relato.

## Execução no Debian — 07/12/2026

A entrega foi aplicada sobre `e1ef329`, branch local `refactor/arquitetura-modular`, sem descartar a reorganização. Node 22.23.3. `bash scripts/llm/preparar-local.sh` terminou com código 0 em cerca de 18 min 28 s, incluindo o download do pacote e dos pesos.

- Runtime: Ollama 0.40.21 em `~/.local/share/moah/ollama`, fora do `PATH`. Unidade de usuário `moah-llm.service` habilitada e ativa. `ss` mostrou escuta somente em `127.0.0.1:11434`.
- Pesos: `qwen3.5:9b`, cerca de 6,2 GB em `/media/projetos/models/ollama`. Contexto da unidade: 4096. Uma inferência paralela.
- GPU: RTX 5070, 12227 MiB, driver 615.71.10, sem alteração de driver. Durante a conversa, `nvidia-smi` ficou em torno de 7,9 GiB e 76–89% de utilização. `ollama ps` registrou processador 100% GPU, contexto 4096 e runner llamacpp. A sonda do diagnóstico, já com o modelo carregado, levou 780 ms no HTTP: 189 ms para 512 tokens de prompt e 578 ms para 55 tokens, cerca de 93 tokens/s.
- Configuração: `voz preparar` gravou `llm` só depois de `pronto=true`. Modo 0600, um backup privado sem bloco `llm`, e as chaves `google`, `review`, `timezone` e `voz` permaneceram. `voz diagnostico` repetiu `pronto=true`, provedor `openai-compatible`, modelo `qwen3.5:9b`, sem gravar de novo.
- Conversa por texto, mesma sessão temporária, origem `modelo` e `qwen3.5:9b`: “O que que você faz?” descreveu tarefas, agenda, pendências e clima (694 ms). “Como assim? Me dá um exemplo.” permaneceu nesse assunto e pediu um exemplo de volta (1008 ms). “Quero que você me ajude a organizar uma coisa.” perguntou se era Imex, Aluai ou lembrete pessoal (714 ms). “Beleza MOAH, obrigado!” não encerrou na primeira geração do modelo; o código agora reconhece essa frase e responde “Até depois.”, com a sessão zerada. “Qual é a capital do Paraná?” respondeu Curitiba (472 ms). “Qual foi o assunto da última mensagem no meu e-mail?” tentou um contexto indisponível e não inventou assunto. “Você consegue ler meu Gmail?” disse que não acessa o Gmail.
- Testes neste Debian, depois do ajuste da despedida e do turno sem modelo: arquitetura com 55 dependências legadas e 3 testes; suíte `npm test` com 182 testes, todos passaram. O teste de turno força `MOAH_LLM_PROVIDER=simulator` para continuar cobrindo a recusa sem depender do config privado. A ponte `scripts/voz/test_diagnostico_modelo.py` passou no venv do projeto; o Python do sistema não tem numpy.
- Arquivos temporários da conversa foram removidos. Nenhum peso, config, token ou áudio entrou no Git.

## Próximo passo

Airton valida o áudio com `npm run moah -- voz uso`. Isso não está feito: não há relato de JBL nem de câmera. O verificador continua `validado: false`.

## Fontes oficiais consultadas

- https://docs.ollama.com/linux — pacote e instalação Linux.
- https://ollama.com/library/qwen3.5:9b — candidato registrado e pacote.
- https://docs.ollama.com/api/tags — modelos locais instalados.
- https://docs.ollama.com/api/openai-compatibility — chat completions, response_format e reasoning_effort.

Commit sugerido: `fix(voz): preparar modelo local e recuperar conversa sem encerrar sessao`.
