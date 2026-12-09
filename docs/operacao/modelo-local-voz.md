# Preparar o motor da conversa

Em 07/12/2026, o levantamento fornecido por Airton confirmou ausência de bloco `llm`, variáveis, runtime, processo, pesos e porta local. A mensagem da voz vinha do simulador padrão convertido em provedor nulo. Não havia modelo real a restaurar: é necessário instalá-lo.

A preparação usa a escolha da ADR 0007: Ollama local, `qwen3.5:9b`, `127.0.0.1:11434/v1`, contexto inicial 4096. O candidato tem pacote de cerca de 7,6 GB; o runtime é um download adicional. Referências oficiais: [Linux](https://docs.ollama.com/linux), [modelo](https://ollama.com/library/qwen3.5:9b), [compatibilidade HTTP](https://docs.ollama.com/api/openai-compatibility).

## Na máquina de uso

Após aplicar esta entrega, com Node 22.16+ da linha 22, curl, tar, zstd, Python 3, systemd de usuário e driver NVIDIA funcionando:

```bash
bash scripts/llm/preparar-local.sh
npm run moah -- voz uso
```

O primeiro comando instala o runtime no usuário em `$XDG_DATA_HOME/moah/ollama` ou `~/.local/share/moah/ollama`, sem sudo e sem alterar driver. Se `ollama` já estiver no PATH, reutiliza essa instalação. Os pesos ficam em `/media/projetos/models/ollama`. Um serviço já acessível é reutilizado; caso contrário, é criada a unidade `moah-llm.service`, com bind em loopback e uma inferência paralela. O serviço sobe com a sessão do usuário, sem configurar execução depois do logout.

A preparação precisa de espaço livre no volume dos pesos e no volume do runtime. Não remove arquivos pessoais para obter espaço. Downloads podem levar vários minutos. O instalador usa o endereço oficial do pacote Linux NVIDIA e registra a versão instalada; não altera o pacote de driver.

Só após uma resposta válida pelo cliente e parser reais do diálogo, `voz preparar` grava `llm` no arquivo privado. Google, review, timezone e voz são mantidos. Há backup privado do arquivo anterior e escrita com modo 0600. A preparação não baixa nada por conta própria: é o script explícito que instala motor/pesos.

## Comandos separados

```bash
npm run moah -- voz diagnostico
npm run moah -- voz preparar --modelo qwen3.5:9b
systemctl --user status moah-llm.service
journalctl --user -u moah-llm.service -n 50
```

`diagnostico` não altera configuração e não abre microfone. `preparar` usa um modelo já instalado e só salva depois de validar. Com variáveis `MOAH_LLM_*`, é preciso conferir a sobreposição antes de preparar o arquivo. Um provedor configurado em outro endereço não é trocado silenciosamente.

O perfil `voz uso` agora verifica o provedor antes da captura. Sem motor/configuração válida ele aponta a causa no terminal, em vez de abrir uma falsa sessão de conversa. `voz escutar` e os comandos de prova acústica continuam disponíveis para diagnóstico especializado sem depender de LLM.

## Falhas e retomada

Diagnósticos distinguem ausência de configuração, conexão, timeout, autenticação, HTTP e contrato inválido. Não incluem corpo de erro, prompt, credencial ou URL. Falhas do diálogo chegam ao terminal mesmo quando o diagnóstico de sucesso não está habilitado.

Se o motor falhar durante a conversa, o contexto fica aberto e a falha é explicada brevemente. Não há retry automático de ação. O pedido seguinte tenta o provedor novamente pelo caminho normal; comandos locais conhecidos continuam disponíveis. Perguntar o significado do erro recebe explicação, não a mesma mensagem repetida. Uma recuperação bem-sucedida limpa o estado de falha.

Conteúdo ausente ou ambíguo deve levar o modelo a esclarecer o que falta. Uma falha de conexão não deve ser tratada como “não entendi”. Esse comportamento precisa de avaliação do modelo real, além de testes do contrato.

## Validação

O diagnóstico usa uma sessão sintética nova e não executa capacidades propostas pelo modelo. HTTP 200 ou JSON válido não provam naturalidade, uso efetivo da GPU ou áudio. O [roteiro do Cursor](../../cursror-dev/18-ativar-modelo-local-voz.md) exige conversa por texto com contexto, medição do servidor e teste real de voz por Airton.
