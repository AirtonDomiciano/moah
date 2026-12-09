# Testar a conversa de voz

Base revisada: `223fe5d`, branch `fix/dialogo-contextual-geral`. Aplicar o patch nessa base ou revisar conflitos se houver novos commits. Não substituir configuração privada nem arquivos de áudio/modelo.

Requer Node 22.16+ da linha 22, dependências instaladas, servidor de modelo configurado e o runtime de voz já usado no Debian.

## Preparar o modelo ausente

Se não há runtime/pesos/configuração, siga primeiro [preparação do motor local](modelo-local-voz.md). O perfil voz uso agora verifica o modelo antes da escuta; o simulador não passa nesse aceite.

## Primeiro, validar o modelo por texto

```bash
npm run typecheck
npm run build
MOAH_DIALOGUE_DIAGNOSTICS=1 npm run moah -- voz pedido --dominio pessoal --dialogo /tmp/moah-conversa-validacao.json --texto 'Boa! Vamos conversar?'
npm run moah -- voz pedido --dominio pessoal --dialogo /tmp/moah-conversa-validacao.json --texto 'Me explica uma API'
npm run moah -- voz pedido --dominio pessoal --dialogo /tmp/moah-conversa-validacao.json --texto 'Agora dá um exemplo disso'
```

O diagnóstico deve indicar a origem do modelo. Se indicar configuração inválida, indisponibilidade, inferência ou contrato inválido, investigar essa causa antes de atribuir o problema ao microfone. Não alterar provedor, endereço ou modelo por suposição. O simulador não faz conversa livre. O arquivo temporário contém a conversa: manter fora do Git e excluir após o teste.

## Depois, usar a voz

Opcionalmente informe a cidade para dispensar a primeira pergunta. O exemplo é uma configuração local, não um valor imposto pelo programa:

```bash
MOAH_WEATHER_CITY='Pato Branco, PR' MOAH_DIALOGUE_DIAGNOSTICS=1 npm run moah -- voz uso
```

Sem a variável, execute `npm run moah -- voz uso`; ele pergunta a cidade ao consultar a previsão. Para pedir outra cidade, diga “Vai chover hoje em Curitiba, PR?”. Depois de uma ambiguidade, diga cidade e estado. Não há localização automática.

1. Chame “MOAH!”. Deve saudar “Opa, Airton! Pode falar.” uma vez.
2. Pergunte “Vai chover hoje?”. Deve consultar a Open-Meteo ou explicar a falha. Sem dados, não pode afirmar que o dia está bom.
3. Diga “Beleza, estou pensando em correr hoje.” sem chamar o nome novamente. O modelo deve relacionar a fala à previsão consultada, preservando a incerteza.
4. Diga “Obrigado, mas me explica outra coisa.”. A sessão continua.
5. Encerre com “Beleza MOAH, obrigado!”. Deve se despedir e voltar a `aguardando`.
6. Chame outra vez. A nova sessão não deve recuperar a proposta anterior. Repita com silêncio prolongado como encerramento.
7. Repita em JBL e câmera, com seleção padrão e troca/desconexão. Registre apenas aprovação/falha e diagnóstico técnico; áudio real fica fora do Git.

Consulta de clima não depende do LLM, mas a conversa livre da etapa 3 depende. Hoje/amanhã usam o dia local da cidade retornado pelo serviço. A capacidade trata uma consulta meteorológica por turno; combinar clima e ações em um plano não é suportado neste capítulo.

## Verificação automática

```bash
npm run typecheck
npm test
node --disable-warning=ExperimentalWarning --test dist/tests/weather-dialogue.test.js dist/tests/contextual-dialogue.test.js dist/tests/voice-dialogue.test.js
```

Esses testes não comprovam reconhecimento acústico, qualidade do modelo real, latência ou reprodução no headset. Veja [relatório](../../cursror-dev/execucoes/2026-12-07-004-conversa-voz-contexto.md).
