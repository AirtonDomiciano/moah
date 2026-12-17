export const HELP = `Uso:
  moah [--json] <comando> [opções]

Comandos:
  moah registrar atividade --dominio <pessoal|imex|aluai> --texto <texto> [opções]
  moah registrar reuniao --dominio <pessoal|imex|aluai> --texto <texto> [opções]
  moah listar dia [--data AAAA-MM-DD] [--dominio <domínio>] [--projeto <nome>]
  moah pendencias [--dominio <domínio>] [--projeto <nome>] [--estado pendente|concluida|todas]
  moah concluir <id-da-acao>
  moah checkpoint --dominio <domínio> --resumo <texto> [--projeto <nome>] [--proximo <texto>]
  moah onde-paramos --dominio <domínio> [--projeto <nome>]
  moah resumo [--data AAAA-MM-DD] [--dominio <domínio>] [--projeto <nome>]
  moah conversar --dominio <domínio> [--projeto <nome>] [--texto <pergunta>] [--provedor simulator|openai-compatible]
  moah governanca propor --dominio <domínio> --alvo <alvo> [--ferramenta eco_sintetico] [--param chave=valor]
  moah governanca conceder|negar|revogar|ver <id>
  moah governanca executar --aprovacao <id> --dominio <domínio> --alvo <alvo> [--param chave=valor]
  moah governanca pausar|retomar|pausa|auditoria
  moah armazenamento verificar|backup|restaurar|previa|migrar
  moah servico saude|iniciar|enfileirar|processar|parar|recuperar
  moah agenda sincronizar --arquivo <json-sintetico com dominio>
  moah agenda tick|listar
  moah agenda adiar --lembrete <id> --ate <instante ISO>
  moah reuniao importar --arquivo <transcricao.txt>
  moah reuniao ver --id <reu_> --dominio <domínio>
  moah reuniao acompanhar
  moah reuniao participacao --codigo <abc-defg-hij> --estado preparacao|aguardando|chamada|saida --instante <ISO>
  moah reuniao servico instalar
  moah reuniao detector instalar --extensao <id>
  moah voz estado|simular --roteiro <json-simulacao>
  moah conta google conectar --dominio imex
  moah conta google estado
  moah conta google desconectar --dominio imex
  moah voz pedido --texto <pedido> [--dominio pessoal|imex|aluai] [--dialogo <arquivo absoluto>]
  moah voz diagnostico
  moah voz preparar [--modelo <nome-local-instalado>]
  moah voz uso [--dominio pessoal|imex|aluai] [--microfone jbl|camera]
  moah voz lembrete --id <job> --resultado entregue|falha|proxima [--erro <texto>]
  moah voz avisos --dominio imex
  moah voz aviso --id <job> --resultado entregue|falha|descartado [--erro <texto>]
  moah browser ajuda|autenticar|us <id> [--dominio imex] [--confirmar sim]
  moah review contexto
  moah review us <número> [--execucao rev_<uuid>] [--dominio imex]
  moah discovery scan|refresh|status|list|watch|doctor|classificar [--raiz <diretório>] [--dominio imex|aluai|pessoal|agentes|nao-classificado] [--tipo <tipo>] [--disponivel sim|nao|todos] [--nome <trecho>] [--id <id>]
  moah agentes descobrir|listar|diagnostico|selecionar [--id <id>] [--aplicar sim]
  moah projetos listar|buscar [--nome <trecho>]
  moah dados estado|preparar --confirmar sim
  moah yogurt estado|habilitar|desabilitar
  moah yogurt listar [--de AAAA-MM-DD] [--ate AAAA-MM-DD] [--texto <assunto>]
  moah yogurt buscar --texto <assunto>
  moah yogurt ver|resumo|acoes|transcricao --id <id> | --ultima sim | --data AAAA-MM-DD [--texto <assunto>]
  moah yogurt transcricao --id <id> [--arquivo <caminho absoluto fora do repositório>]
  moah yogurt registrar --id <id> --indice <n> --dominio pessoal|imex|aluai
  moah voz ouvir --voz espeak|faber|cadu|jeff|edresson|tugao
  moah voz hardware --habilitar sim [--microfone jbl|camera]
  moah voz escutar --habilitar sim [--microfone jbl|camera] [--modelo /caminho/modelo.onnx] [--limiar 0.5] [--diagnostico sim] [--salvar-wavs sim] [--depurar sim] [--depurar-porta 5678] [--pedido 8] [--espera 4] [--silencio 0.7] [--pico-fala 200] [--arranque 1.7] [--confirmar-ativacao acustico|stt|sim|nao] [--modo-verificador producao|manual|teste] [--verificador /caminho/verificador.onnx] [--limiar-verificador 0.95] [--gravar-diagnostico sim]
  Python (fora da CLI): scripts/voz/treinar_verificador.py treinar|calibrar
  moah voz coletar --iniciar sim [--microfone jbl|camera] [--sessao 01] [--tomada 2] [--vezes 10] [--segundos 4] [--ouvir sim] [--frase MOAH] [--prefixo moah]
  moah voz validar [--sessao 01]
  moah ajuda

Opções comuns de registro:
  --projeto <nome>
  --quando <instante>       omissão: instante do relógio nesta invocação
  --decisao <texto>         repetível; só o texto informado
  --acao <especificação>    repetível
  --proximo <texto>
  --ref <referência>        repetível
  --origem user_report
  --agente manual

Especificação de --acao:
  descricao
  descricao ;; responsavel=Nome
  descricao ;; responsavel=Nome ;; prazo=AAAA-MM-DD

Instantes aceitos:
  AAAA-MM-DD                         00:00:00 no fuso configurado
  AAAA-MM-DDTHH:mm[:ss]              interpretado no fuso configurado
  AAAA-MM-DDTHH:mm:ssZ               UTC
  AAAA-MM-DDTHH:mm:ss±HH:MM          deslocamento explícito
  Textos como "sexta" ou "amanhã" são rejeitados, sem registro parcial.

Saída:
  Texto legível por padrão. --json escreve somente JSON na saída padrão.
  Erros vão para a saída de erro, com código diferente de zero e sem stack trace.

Códigos de saída:
  0  sucesso, inclusive consulta vazia
  1  uso, validação ou ação já concluída
  2  identificador inexistente
  3  falha de persistência ou do provedor do modelo

Arquivos:
  Dados: $MOAH_DATA_DIR, ou $XDG_DATA_HOME/moah, ou ~/.local/share/moah
  Configuração: $MOAH_CONFIG_DIR, ou $XDG_CONFIG_HOME/moah, ou ~/.config/moah
  config.json: { "timezone": "America/Sao_Paulo", "storage": {}, "agenda": {}, "voz": { "sintese": "faber" } }
  voz.sintese escolhe a fala do laço. Omissão usa faber. Se o Piper falhar, o laço fala com espeak.
  google opcional: clientId, clientSecret e calendarios por domínio. Sem id, pessoal e imex usam primary da conta daquele domínio.
  Cada domínio tem o próprio token em $MOAH_DATA_DIR/contas/google/<dominio>.json, fora do Git. A consulta usa só o arquivo do domínio pedido.
  moah conta google conectar --dominio imex reutiliza o clientId já configurado, pede leitura da agenda e o endereço da conta, e abre o navegador para escolher a conta.
  O arquivo antigo contas/google.json permanece sem vínculo. A conexão pessoal ainda não está disponível.
  storage opcional: volume.mount, volume.uuid, volume.label, documentsDir, derivedDir, backupDir
  agenda opcional: quietStart e quietEnd em HH:mm; omissão usa 22:00–07:00
  agenda.avisos opcional: habilitado (omissão true), antecedenciasMinutos (omissão 10 e 2), atrasoMinutos (5), repetirMinutos (5), limiteRepeticoes (3) e janelaMinutos (45)
  voz.saida opcional: trecho do nome da saída de áudio. Omissão usa o sink padrão do PipeWire. Não use o id numérico.
  Sem --microfone, moah voz uso e moah voz escutar seguem a entrada padrão do PipeWire e acompanham troca, desconexão e reconexão. --microfone jbl ou camera espera essa entrada e não troca sozinho. A saída não segue o microfone.
  Depois de MOAH, a sessão continua sem repetir o nome. O silêncio de cerca de 30 s sem fala do usuário volta à espera, sem aviso. --dialogo guarda só o contexto temporário dessa sessão e é apagado ao encerrar. A interrupção durante a fala do MOAH não está disponível.
  Pedido explícito de review segue direto. Fala parecida, com palavra incerta, pergunta antes e só encaminha depois de sim, isso ou pode fazer. A proposta fica na sessão.
  moah reuniao acompanhar fala os avisos da Imex sem esperar o nome MOAH. moah reuniao servico instalar grava a unidade de usuário e não a inicia.
  A extensão extensao/meet-participacao informa chamada ativa. Preparação, espera e aba aberta não contam como entrada.
  yogurt opcional: habilitado (omissão false), socket absoluto ou null, timeoutMs entre 1000 e 120000.
  review opcional: comando (omissão cursor), workspace absoluto do Cursor IMEX e timeoutMs entre 1000 e 3600000 (omissão 900000).
  moah review contexto só confere comando, autenticação, workspace, MCPs e a skill. Não envia review.
  moah review us envia análise somente se essa conferência passar. O escopo é analise: sem comentário, voto ou alteração de código. Não há reenvio automático.
  Sem habilitado, a CLI não abre o socket. O socket padrão é $XDG_CONFIG_HOME/Yogurt/mcp.sock, ou ~/.config/Yogurt/mcp.sock.
  A consulta lê reuniões locais. Ela não inicia gravação e não envia transcrição a modelo remoto.
  O laço imex consulta a agenda ao iniciar e depois a cada hora. Os avisos saem da fila local.
  Uma mudança feita entre duas consultas pode passar despercebida. Com o MOAH parado ou o computador desligado, não há fala.
  O volume só é aceito depois da verificação de montagem e UUID. Pasta existente não confirma o SSD.
  llm opcional: provider, baseUrl, model, modelsDir, timeoutMs, maxToolCalls
  modelsDir é o diretório dos pesos, absoluto e fora do Git. O adaptador HTTP não lê esses arquivos.
  Variáveis: MOAH_LLM_PROVIDER, MOAH_LLM_BASE_URL, MOAH_LLM_MODEL, MOAH_LLM_MODELS_DIR, MOAH_LLM_TIMEOUT_MS, MOAH_LLM_MAX_TOOL_CALLS
  MOAH_LLM_API_KEY, se existir, só vai no cabeçalho Authorization e não entra no arquivo nem no log.
  Sem llm configurado, conversar usa o simulador. Na sessão de voz, o modelo só entra se o provedor openai-compatible estiver configurado e responder. Sem isso, a conversa diz que o modelo está indisponível, encerra o turno e volta a esperar o nome. Os comandos determinísticos continuam e mantêm a sessão. Configuração inválida não é escondida.
  governanca é decisão manual na CLI. O modelo não concede, não revoga e não executa.
  Banco: moah.sqlite no diretório de dados. A política não isola o sistema operacional.

Uma reunião registrada aqui é relato do usuário, não presença inferida da agenda.
O resumo do dia agrupa os registros desse dia civil e mostra o estado atual das ações.
“Como está meu dia?” na voz lê a agenda de hoje, as pendências e o último checkpoint do domínio da sessão. Não escolhe prioridade nem trata evento da agenda como presença.
`;
