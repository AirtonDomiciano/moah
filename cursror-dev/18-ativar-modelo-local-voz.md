# Ativar o modelo local e validar a conversa por voz

Data: 07/12/2026. Origem: pedido explícito de Airton para fazer o processo funcionar, priorizando a indisponibilidade. Base desta entrega: `e1ef329`, branch `refactor/arquitetura-modular`. Execute na máquina Debian de Airton, no repositório `/media/projetos/Agents/moah`, preservando mudanças locais.

## Causa confirmada pelo levantamento fornecido por Airton

Não existe bloco `llm`, variável de configuração, runtime instalado, processo ou porta de inferência. O simulador padrão é convertido em provedor nulo na voz. Não é transcrição incompreensível nem evidência de VRAM insuficiente. A decisão existente é Ollama em `http://127.0.0.1:11434/v1`, modelo `qwen3.5:9b`, contexto inicial 4096, pesos fora do Git em `/media/projetos/models/ollama`.

## Prompt para o Cursor local

Você deve concluir a preparação do motor de conversa do MOAH no Debian, e validar o caminho real que a voz usa. A instalação do motor e do modelo documentados faz parte do pedido atual de Airton; não volte a pedir uma confirmação genérica para essa mesma preparação. Uma autenticação do sistema que você não consiga realizar deve ser informada pelo motivo concreto, sem inventar sucesso.

1. Leia AGENTS.md e docs/retomada.md. Confira branch, HEAD e alterações locais. Aplique a entrega sobre a reorganização `e1ef329` ou adapte os caminhos preservando trabalho existente. Não reaplique mudanças já presentes.
2. Revise `scripts/llm/preparar-local.sh`. Execute no Debian com Node 22.16+ da linha 22. O roteiro instala o pacote oficial do Ollama no usuário, cria serviço de usuário restrito a loopback, baixa `qwen3.5:9b`, valida o modelo com o cliente e parser da voz e só então adiciona `llm` ao config privado. Não alterar driver NVIDIA, treinar modelos de ativação, trocar o modelo por outro nem conectar nuvem.
3. Confira dependências antes de executar. Se faltar pacote como zstd, instale a dependência necessária pelo gerenciador do Debian, dentro do acesso autorizado. Não mude permissões recursivamente de `/media/projetos`. Se precisar de senha de administrador e não tiver acesso, peça somente essa intervenção concreta.
4. Execute `bash scripts/llm/preparar-local.sh`. Não encerre a tarefa apenas criando o script ou trocando uma frase. Se falhar, investigue a etapa indicada e prossiga até validar o motor ou identificar impedimento real. Preserve logs privados e não os publique integralmente.
5. Confirme `npm run moah -- voz diagnostico` com `pronto=true`, provedor real e modelo correto. Esse comando testa o mesmo prompt, cliente HTTP e parser do diálogo, sem executar capacidades propostas pelo modelo. Confira a versão do Ollama, a unidade `moah-llm.service`, o bind de loopback e o diretório de pesos. A instalação pelo script não adiciona binário ao PATH: use o caminho instalado quando necessário.
6. Confira GPU com `nvidia-smi` e o `ps` do Ollama após a inferência. Registre uso efetivo de GPU/CPU e latência; não chame uma resposta em CPU de prova na RTX. Não use contexto 256K.
7. Antes do microfone, execute uma conversa por texto com sessão temporária:

```bash
npm run moah -- voz pedido --dominio pessoal --dialogo /tmp/moah-aceite-conversa.json --texto 'O que que você faz?'
npm run moah -- voz pedido --dominio pessoal --dialogo /tmp/moah-aceite-conversa.json --texto 'Como assim? Me dá um exemplo.'
npm run moah -- voz pedido --dominio pessoal --dialogo /tmp/moah-aceite-conversa.json --texto 'Quero que você me ajude a organizar uma coisa.'
npm run moah -- voz pedido --dominio pessoal --dialogo /tmp/moah-aceite-conversa.json --texto 'Beleza MOAH, obrigado!'
```

A primeira resposta deve vir do modelo, a segunda deve usar o assunto anterior, a terceira deve pedir esclarecimento útil e a última deve encerrar e limpar a sessão. Verifique também um conhecimento geral e uma informação que o MOAH não pode localizar. Avalie o conteúdo real; JSON válido sozinho não comprova naturalidade.

8. Execute typecheck, arquitetura e testes. Diferencie falhas do ambiente da análise de falhas no Debian. Não ignore falha nova. Depois deixe pronto `npm run moah -- voz uso` para Airton validar no JBL e câmera. Não declare validação acústica sem o relato correspondente.
9. Atualize retomada e relatório com fatos observados, duração, origem real da resposta, resultados e pendências. Nenhum áudio, peso, config, token ou conversa privada no Git. Os arquivos temporários de conversa são privados e devem ser removidos ao final do teste.

## Aceite

Motor instalado e respondendo no Debian, configuração preservada, diagnóstico real aprovado, conversa por texto com continuidade/esclarecimento/despedida, testes relevantes e comando de voz pronto para a prova de Airton. Falha técnica eventual não deve fingir falta de entendimento nem encerrar automaticamente a sessão. Não afirmar “voz concluída” sem o teste real de microfone.

Commit sugerido: `fix(voz): preparar modelo local e recuperar conversa sem encerrar sessao`.
