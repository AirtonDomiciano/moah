import { intents } from "../src/application/conversation/dialogue-intents.js";
import assert from "node:assert/strict";
import test from "node:test";
import { extendCatalog, defaultContextCatalog, type ContextCatalog } from "../src/application/conversation/context-catalog.js";
import { emptyDialogue, executeDialogueTurn, SESSION_FAREWELL } from "../src/application/voice/voice-dialogue.js";
import { resolveVoiceModel } from "../src/bootstrap/voice-model.js";
import { VOICE_COMMAND_UNAVAILABLE_SPEECH } from "../src/application/voice/voice-request.js";
import type { LlmProvider, LlmCompletionRequest } from "../src/domain/llm.js";
import { cliWorkspace } from "./helpers.js";

test("conversa geral recebe histórico e não executa ferramentas ao explicar", async () => {
  const workspace = cliWorkspace();
  const seen: LlmCompletionRequest[] = [];
  const replies = [
    { kind: "reply", text: "Uma API conecta sistemas." },
    { kind: "reply", text: "Por exemplo, o MOAH consulta sua agenda por uma API." },
  ];
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete(r) {
    if (r.responseSchema?.name === "moah_intent") return { provider: "openai-compatible" as const, model: "fixture", content: JSON.stringify({ intencao: intents.general }), toolCalls: [] };
    seen.push(r);
    return { provider: "openai-compatible", model: "fixture", content: JSON.stringify(replies.shift()), toolCalls: [] };
  } };
  const base = { context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() }, domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} }, provider };
  try {
    const first = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Me explica uma API" });
    const next = await executeDialogueTurn({ ...base, state: first.dialogo, text: "Dá um exemplo" });
    assert.match(next.speak!, /agenda/);
    assert.equal(next.tool, null);
    assert.ok(seen[1]!.messages.some(m => m.content === "Uma API conecta sistemas."));
    assert.deepEqual(seen[1]!.tools, []);
  } finally { workspace.cleanup(); }
});

test("lembrete autorizado pela política executa e a pergunta seguinte não repete a ação", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
    calls++;
    return { provider: "openai-compatible", model: "fixture", content: JSON.stringify(calls === 1 ? { kind: "request", action: "reminder", value: "Me lembra de beber água daqui a dois minutos" } : { kind: "reply", text: "Você pediu um lembrete de água." }), toolCalls: [] };
  } };
  const base = { context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() }, domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} }, provider };
  try {
    const proposed = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Me avisa de beber água em dois minutos" });
    assert.match(proposed.speak ?? "", /Lembrete criado/);
    assert.equal(calls, 1);
    const why = await executeDialogueTurn({ ...base, state: proposed.dialogo, text: "por quê?" });
    assert.equal(why.tool, null);
    assert.equal(why.dialogo.propostaGeral, null);
  } finally { workspace.cleanup(); }
});

test("ferramenta inventada pelo modelo falha fechada", async () => {
  const workspace = cliWorkspace();
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
    return { provider: "openai-compatible", model: "fixture", content: '{"kind":"request","action":"shell","value":"rm"}', toolCalls: [] };
  } };
  try {
    const result = await executeDialogueTurn({ context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() }, domain: "pessoal", google: { clientId: null, clientSecret: null, calendarios: {} }, provider, state: emptyDialogue(), text: "execute algo" });
    assert.equal(result.status, "unavailable");
    assert.equal(result.tool, null);
  } finally { workspace.cleanup(); }
});


test("encerramento contextual limpa a sessão sem acionar ferramenta", async () => {
  const workspace = cliWorkspace();
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
    return { provider: "openai-compatible", model: "fixture", content: '{"kind":"end","text":"Até depois, Airton."}', toolCalls: [] };
  } };
  try {
    const state = emptyDialogue();
    state.turns = [{ papel: "usuario", texto: "Que horas são?" }, { papel: "moah", texto: "São 14 horas." }];
    const r = await executeDialogueTurn({ context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() }, domain: "pessoal", google: { clientId: null, clientSecret: null, calendarios: {} }, provider, state, text: "Seria isso. Obrigado." });
    assert.equal(r.conversa, "encerrada");
    assert.deepEqual(r.dialogo, emptyDialogue());
    assert.equal(r.tool, null);
  } finally { workspace.cleanup(); }
});

test("reação, capacidades, sentido, correção, continuidade, falta, falha, despedida e assunto novo", async () => {
  const workspace = cliWorkspace();
  const seen: LlmCompletionRequest[] = [];
  const script = [
    { kind: "reply", text: "Que bom." },
    { kind: "reply", text: "Posso dizer as horas, ler a agenda e criar um lembrete local. Não anoto nem envio mensagens." },
    { kind: "clarify", text: "Você quis dizer a parte mental do MOAH?", hipotese: "parte mental do MOAH" },
    { kind: "reply", text: "A camada de interpretação lê o sentido da fala antes de escolher uma ação." },
    { kind: "clarify", text: "O que você quis dizer no lugar da parte mental?", hipotese: null },
    { kind: "reply", text: "A interpretação compara a fala com o assunto da sessão." },
    { kind: "reply", text: "Ela usa o histórico recente e o catálogo antes de pedir uma ferramenta." },
    { kind: "request", action: "reminder", value: "beber água" },
    { kind: "request", action: "agenda", value: "hoje" },
    { kind: "request", action: "clock", value: "" },
    { kind: "end", text: "Até depois." },
    { kind: "reply", text: "Uma API é um contrato entre programas." },
    { kind: "reply", text: "Encerrar a reunião é sair da chamada. Esta conversa continua." },
    { kind: "reply", text: "Azul é uma cor." },
  ];
  const provider: LlmProvider = {
    id: "openai-compatible",
    model: "fixture",
    async complete(request) {
    if (request.responseSchema?.name === "moah_intent") return { provider: "openai-compatible" as const, model: "fixture", content: JSON.stringify({ intencao: intents.general }), toolCalls: [] };
      seen.push(request);
      const next = script.shift();
      return { provider: "openai-compatible", model: "fixture", content: JSON.stringify(next), toolCalls: [] };
    },
  };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-07T18:00:00.000Z") },
    domain: "pessoal" as const,
    google: { clientId: null, clientSecret: null, calendarios: {} },
    provider,
  };
  try {
    const reaction = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Boa!" });
    assert.equal(reaction.speak, "Que bom.");
    assert.equal(reaction.tool, null);
    assert.notEqual(reaction.speak, VOICE_COMMAND_UNAVAILABLE_SPEECH);

    const capable = await executeDialogueTurn({ ...base, state: reaction.dialogo, text: "O que você consegue resolver?" });
    assert.match(capable.speak ?? "", /lembrete/);
    assert.match(capable.speak ?? "", /Não anoto/);
    assert.equal(capable.tool, null);
    const catalog = seen[1]?.messages.at(-1)?.content ?? "";
    assert.match(catalog, /mensagemOriginal/);
    assert.match(catalog, /"id":"web"/);
    assert.equal(catalog.includes("32265"), false);

    const vague = await executeDialogueTurn({ ...base, state: capable.dialogo, text: "Seria um fluxo de vetor? A parte de metal do MOAH?" });
    assert.equal(vague.speak, "Você quis dizer a parte mental do MOAH?");
    assert.equal(vague.dialogo.esclarecimento?.hipotese, "parte mental do MOAH");
    assert.equal(vague.tool, null);

    const confirmed = await executeDialogueTurn({ ...base, state: vague.dialogo, text: "Exatamente." });
    assert.match(confirmed.speak ?? "", /interpretação/);
    assert.equal(confirmed.tool, null);
    assert.equal(confirmed.dialogo.propostaGeral ?? null, null);
    const confirmation = seen[3]?.messages.at(-1)?.content ?? "";
    assert.match(confirmation, /parte mental do MOAH/);
    assert.match(confirmation, /Exatamente/);

    const corrected = await executeDialogueTurn({ ...base, state: confirmed.dialogo, text: "Não, eu quis dizer outra coisa." });
    assert.match(corrected.speak ?? "", /O que você quis dizer/);
    assert.equal(corrected.dialogo.esclarecimento?.pergunta.includes("parte mental"), true);
    assert.equal(corrected.tool, null);

    const followed = await executeDialogueTurn({ ...base, state: corrected.dialogo, text: "A camada que lê a fala." });
    assert.match(followed.speak ?? "", /assunto da sessão/);
    const how = await executeDialogueTurn({ ...base, state: followed.dialogo, text: "E como isso funciona?" });
    assert.match(how.speak ?? "", /histórico/);
    assert.equal(how.tool, null);

    const missing = await executeDialogueTurn({ ...base, state: how.dialogo, text: "Me avisa de beber água." });
    assert.match(missing.speak ?? "", /minutos ou segundos/);
    assert.equal(missing.tool, null);
    assert.equal(missing.dialogo.propostaGeral ?? null, null);
    assert.ok(missing.dialogo.esclarecimento);

    const failed = await executeDialogueTurn({ ...base, state: missing.dialogo, text: "Tem compromisso hoje?" });
    assert.match(failed.speak ?? "", /domínio/);
    assert.equal(failed.speak?.includes("De qual data"), false);
    assert.equal(failed.tool, null);
    assert.equal(failed.dialogo.agendaPendente?.data, "2026-12-07");
    const why = await executeDialogueTurn({ ...base, state: failed.dialogo, text: "Por quê?" });
    assert.equal(why.tool, null);
    assert.match(why.speak ?? "", /Não vou repetir/);
    assert.equal(why.speak?.includes("horas"), false);

    const farewell = await executeDialogueTurn({ ...base, state: why.dialogo, text: "Então fica assim. Obrigado." });
    assert.equal(farewell.conversa, "encerrada");
    assert.equal(farewell.tool, null);
    assert.deepEqual(farewell.dialogo, emptyDialogue());

    const continued = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Valeu, agora me explica uma API." });
    assert.equal(continued.conversa, "aberta");
    assert.match(continued.speak ?? "", /contrato/);
    assert.equal(continued.tool, null);

    const meeting = await executeDialogueTurn({ ...base, state: continued.dialogo, text: "Como encerrar uma reunião?" });
    assert.equal(meeting.conversa, "aberta");
    assert.match(meeting.speak ?? "", /chamada/);

    const clock = await executeDialogueTurn({ ...base, state: meeting.dialogo, text: "Que horas são?" });
    assert.match(clock.speak ?? "", /horas/);
    const shifted = await executeDialogueTurn({ ...base, state: clock.dialogo, text: "Deixa a hora. Me fala só uma cor." });
    assert.equal(shifted.speak, "Azul é uma cor.");
    assert.equal(shifted.tool, null);
    assert.equal(shifted.speak?.includes("horas"), false);
  } finally {
    workspace.cleanup();
  }
});

test("confirmação de sentido não executa o pedido que o modelo devolver", async () => {
  const workspace = cliWorkspace();
  const provider: LlmProvider = {
    id: "openai-compatible",
    model: "fixture",
    async complete() {
      return { provider: "openai-compatible", model: "fixture", content: '{"kind":"request","action":"clock","value":""}', toolCalls: [] };
    },
  };
  const state = emptyDialogue();
  state.esclarecimento = { pergunta: "Você quis dizer a parte mental?", hipotese: "parte mental" };
  try {
    const confirmed = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() },
      domain: "aluai",
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider,
      state,
      text: "Exatamente.",
    });
    assert.equal(confirmed.tool, null);
    assert.match(confirmed.speak ?? "", /Não vou executar/);
    assert.equal(confirmed.speak?.includes("horas"), false);
  } finally {
    workspace.cleanup();
  }
});

test("sem modelo a conversa não vira comando indisponível e o relógio continua", async () => {
  const workspace = cliWorkspace();
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-07T18:00:00.000Z") },
    domain: "imex" as const,
    google: { clientId: null, clientSecret: null, calendarios: {} },
    provider: null,
    modeloFalha: { etapa: "provedor" as const, categoria: "modelo_indisponivel" as const },
  };
  const chunks: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.env.MOAH_DIALOGUE_DIAGNOSTICS = "1";
  process.stderr.write = ((chunk: string | Uint8Array) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    const reaction = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Boa!" });
    assert.match(reaction.speak ?? "", /Não estou conseguindo conversar agora/);
    assert.equal(reaction.conversa, "aberta");
    assert.notEqual(reaction.speak, VOICE_COMMAND_UNAVAILABLE_SPEECH);
    const capable = await executeDialogueTurn({ ...base, state: reaction.dialogo, text: "O que você pode fazer?" });
    assert.match(capable.speak ?? "", /code review/);
    assert.match(capable.speak ?? "", /Não anoto/);
    const clock = await executeDialogueTurn({ ...base, state: capable.dialogo, text: "Que horas são?" });
    assert.match(clock.speak ?? "", /horas/);
    const joined = chunks.join("");
    assert.match(joined, /"origem":"deterministico"/);
    assert.match(joined, /"categoria":"modelo_indisponivel"/);
    assert.equal(joined.includes("Boa"), false);
    assert.equal(joined.includes("http"), false);
  } finally {
    process.stderr.write = original;
    delete process.env.MOAH_DIALOGUE_DIAGNOSTICS;
    workspace.cleanup();
  }
});

test("falha de inferência preserva o relógio e o diagnóstico não traz a fala", async () => {
  const workspace = cliWorkspace();
  const chunks: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.env.MOAH_DIALOGUE_DIAGNOSTICS = "1";
  process.stderr.write = ((chunk: string | Uint8Array) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  const provider: LlmProvider = {
    id: "openai-compatible",
    model: "fixture",
    async complete() {
      throw new Error("conexao recusada em segredo");
    },
  };
  try {
    const clock = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-07T18:00:00.000Z") },
      domain: "pessoal",
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider,
      state: emptyDialogue(),
      text: "Que horas são?",
    });
    assert.match(clock.speak ?? "", /horas/);
    assert.equal(clock.conversa, "aberta");
    const lost = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-07T18:00:00.000Z") },
      domain: "pessoal",
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider,
      state: clock.dialogo,
      text: "Boa!",
    });
    assert.equal(lost.speak, "Não consegui responder agora. Podemos tentar de novo?");
    assert.equal(lost.conversa, "aberta");
    const joined = chunks.join("");
    assert.match(joined, /"categoria":"falha_inferencia"/);
    assert.match(joined, /"etapa":"inferencia"/);
    assert.equal(joined.includes("segredo"), false);
    assert.equal(joined.includes("Que horas"), false);
  } finally {
    process.stderr.write = original;
    delete process.env.MOAH_DIALOGUE_DIAGNOSTICS;
    workspace.cleanup();
  }
});

test("fato atual não inventa data e não leva dado privado para a consulta", async () => {
  const workspace = cliWorkspace();
  const seen: LlmCompletionRequest[] = [];
  const provider: LlmProvider = {
    id: "openai-compatible",
    model: "fixture",
    async complete(request) {
    if (request.responseSchema?.name === "moah_intent") return { provider: "openai-compatible" as const, model: "fixture", content: JSON.stringify({ intencao: intents.general }), toolCalls: [] };
      seen.push(request);
      return {
        provider: "openai-compatible",
        model: "fixture",
        content: '{"kind":"reply","text":"O episódio estreia em 20/03/2026."}',
        toolCalls: [],
      };
    },
  };
  const state = emptyDialogue();
  state.us = "32265";
  state.assunto = "review";
  state.proposta = { intencao: "review_us", us: "32265" };
  state.propostaGeral = "revisar a US 32265";
  state.turns = [{ papel: "usuario", texto: "Revisa a US 32265 da Imex." }, { papel: "moah", texto: "Review encaminhado." }];
  try {
    const result = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() },
      domain: "imex",
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider,
      state,
      text: "Quando estreia o próximo episódio?",
    });
    assert.equal(result.tool, null);
    assert.equal(result.speak, "Não tenho pesquisa na internet. Não vou inventar essa informação.");
    assert.equal(result.speak?.includes("32265"), false);
    assert.equal(result.speak?.includes("2026"), false);
    assert.equal(result.dialogo.propostaGeral ?? null, null);
    const sent = seen[0]?.messages.map((message) => message.content).join("\n") ?? "";
    assert.equal(sent.includes("32265"), false);
    assert.equal(sent.includes("Review encaminhado"), false);
  } finally {
    workspace.cleanup();
  }
});

test("contexto especializado não abre conta de outro domínio nem consulta estudo de inglês", async () => {
  const workspace = cliWorkspace();
  const replies = [
    { kind: "context", contexto: "imex" },
    { kind: "context", contexto: "ingles" },
    { kind: "reply", text: "Um episódio é um capítulo de uma série." },
  ];
  const provider: LlmProvider = {
    id: "openai-compatible",
    model: "fixture",
    async complete() {
      return { provider: "openai-compatible", model: "fixture", content: JSON.stringify(replies.shift()), toolCalls: [] };
    },
  };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() },
    domain: "pessoal" as const,
    google: { clientId: null, clientSecret: null, calendarios: {} },
    provider,
  };
  try {
    const imex = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Me fala da Imex." });
    assert.match(imex.speak ?? "", /não está disponível nesta sessão/);
    assert.equal(imex.tool, null);
    const english = await executeDialogueTurn({ ...base, state: imex.dialogo, text: "E o meu inglês?" });
    assert.match(english.speak ?? "", /não tem memória disponível/);
    assert.equal(english.tool, null);
    const general = await executeDialogueTurn({ ...base, state: english.dialogo, text: "O que é um episódio?" });
    assert.equal(general.speak, "Um episódio é um capítulo de uma série.");
    assert.equal(general.tool, null);
  } finally {
    workspace.cleanup();
  }
});

test("um contexto sintético entra no catálogo sem lógica nova e a conversa geral não o consulta", async () => {
  const workspace = cliWorkspace();
  let horta = 0;
  let imex = 0;
  const baseCatalog = defaultContextCatalog();
  const withHorta = extendCatalog(
    baseCatalog,
    {
      id: "horta",
      descricao: "Horta sintética",
      fonte: "memoria:horta",
      capacidades: [],
      dominios: ["pessoal"],
      privado: true,
    },
    { fonte: "memoria:horta", read: () => { horta += 1; return "Há tomates no canteiro 2."; } },
  );
  const catalog: ContextCatalog = extendCatalog(
    withHorta,
    {
      id: "pomar",
      descricao: "Pomar sintético",
      fonte: "memoria:pomar",
      capacidades: [],
      dominios: ["pessoal"],
      privado: true,
    },
    { fonte: "memoria:pomar", read: () => "O pomar tem três limoeiros." },
  );
  catalog.memorias = catalog.memorias.map((item) => item.fonte === "ledger:imex"
    ? { fonte: item.fonte, read: () => { imex += 1; return "Segredo da US 32265."; } }
    : item);
  const seen: LlmCompletionRequest[] = [];
  const script = [
    { etapas: [{ tipo: "responder", texto: "Uma API conecta sistemas." }] },
    { etapas: [{ tipo: "recuperar", contextos: ["horta"], consulta: "tomate" }] },
    { etapas: [{ tipo: "responder", texto: "Amanhã você pode colher esses tomates." }] },
    { etapas: [{ tipo: "recuperar", contextos: ["horta", "pomar", "imex"], consulta: "estado" }] },
    { etapas: [{ tipo: "recuperar", contextos: [], consulta: "" }] },
    { etapas: [{ tipo: "recuperar", contextos: ["laboratorio"], consulta: "tudo" }] },
  ];
  const provider: LlmProvider = {
    id: "openai-compatible",
    model: "fixture",
    async complete(request) {
    if (request.responseSchema?.name === "moah_intent") return { provider: "openai-compatible" as const, model: "fixture", content: JSON.stringify({ intencao: intents.general }), toolCalls: [] };
      seen.push(request);
      return { provider: "openai-compatible", model: "fixture", content: JSON.stringify(script.shift()), toolCalls: [] };
    },
  };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() },
    domain: "pessoal" as const,
    google: { clientId: null, clientSecret: null, calendarios: {} },
    provider,
    catalogo: catalog,
  };
  try {
    const general = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Me explica uma API" });
    assert.equal(general.speak, "Uma API conecta sistemas.");
    assert.equal(general.tool, null);
    assert.equal(horta, 0);
    assert.equal(seen[0]?.messages[0]?.content.includes("imex"), false);

    const selected = await executeDialogueTurn({ ...base, state: general.dialogo, text: "O que tem na horta?" });
    assert.match(selected.speak ?? "", /canteiro 2/);
    assert.equal(selected.tool, null);
    assert.equal(horta, 1);
    assert.equal(imex, 0);

    const next = await executeDialogueTurn({ ...base, state: selected.dialogo, text: "E amanhã?" });
    assert.match(next.speak ?? "", /colher/);
    assert.equal(horta, 1);
    assert.match(seen[2]?.messages.map((message) => message.content).join("\n") ?? "", /canteiro 2/);

    const several = await executeDialogueTurn({ ...base, state: next.dialogo, text: "Compara a horta e o pomar." });
    assert.match(several.speak ?? "", /tomates/);
    assert.match(several.speak ?? "", /limoeiros/);
    assert.equal(several.speak?.includes("32265"), false);
    assert.equal(imex, 0);

    const ambiguous = await executeDialogueTurn({ ...base, state: several.dialogo, text: "Olha a horta ou o pomar." });
    assert.match(ambiguous.speak ?? "", /Qual contexto/);
    assert.match(ambiguous.speak ?? "", /horta/);
    assert.match(ambiguous.speak ?? "", /pomar/);

    const before = catalog.contextos.length;
    const unknown = await executeDialogueTurn({ ...base, state: ambiguous.dialogo, text: "Consulta o laboratório secreto." });
    assert.match(unknown.speak ?? "", /não está cadastrado/);
    assert.equal(catalog.contextos.length, before);
    assert.equal(catalog.contextos.some((item) => item.id === "laboratorio"), false);
  } finally {
    workspace.cleanup();
  }
});

test("fontes de contextos diferentes se combinam quando cada permissão autoriza", async () => {
  const workspace = cliWorkspace();
  let cofre = 0;
  const catalog = extendCatalog(
    extendCatalog(
      defaultContextCatalog(),
      {
        id: "horta",
        descricao: "Horta",
        fonte: "memoria:horta",
        capacidades: [],
        dominios: ["pessoal"],
        privado: true,
      },
      { fonte: "memoria:horta", read: () => "Há tomates no canteiro 2." },
    ),
    {
      id: "oficina",
      descricao: "Oficina compartilhada",
      fonte: "memoria:oficina",
      capacidades: [],
      dominios: ["pessoal", "imex"],
      privado: true,
    },
    { fonte: "memoria:oficina", read: () => "A plaina está na bancada." },
  );
  const comCofre = extendCatalog(catalog, {
    id: "cofre",
    descricao: "Cofre da Aluai",
    fonte: "memoria:cofre",
    capacidades: [],
    dominios: ["aluai"],
    privado: true,
  }, { fonte: "memoria:cofre", read: () => { cofre += 1; return "Segredo da Aluai 999."; } });
  const provider: LlmProvider = {
    id: "openai-compatible",
    model: "modelo-da-resposta",
    async complete() {
      return {
        provider: "openai-compatible",
        model: "modelo-da-resposta",
        content: JSON.stringify({ etapas: [{ tipo: "recuperar", contextos: ["horta", "oficina", "cofre"], consulta: "estado" }, { tipo: "ferramenta", acao: "web", valor: "" }] }),
        toolCalls: [],
      };
    },
  };
  const chunks: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.env.MOAH_DIALOGUE_DIAGNOSTICS = "1";
  process.stderr.write = ((chunk: string | Uint8Array) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    const result = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() },
      domain: "pessoal",
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider,
      catalogo: comCofre,
      state: emptyDialogue(),
      text: "Junta a horta e a oficina.",
    });
    assert.match(result.speak ?? "", /canteiro 2/);
    assert.match(result.speak ?? "", /plaina/);
    assert.match(result.speak ?? "", /Não tenho pesquisa na internet/);
    assert.equal(result.speak?.includes("999"), false);
    assert.equal(cofre, 0);
    const diag = chunks.join("");
    assert.match(diag, /"modelo":"modelo-da-resposta"/);
    assert.match(diag, /"duracaoMs":\d+/);
    assert.match(diag, /"provedor":"openai-compatible"/);
  } finally {
    process.stderr.write = original;
    delete process.env.MOAH_DIALOGUE_DIAGNOSTICS;
    workspace.cleanup();
  }
});

test("beleza MOAH obrigado encerra sem deixar o modelo manter a sessão", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  const provider: LlmProvider = {
    id: "openai-compatible",
    model: "fixture",
    async complete() {
      calls += 1;
      return { provider: "openai-compatible", model: "fixture", content: '{"etapas":[{"tipo":"responder","texto":"Tem mais alguma coisa hoje?"}]}', toolCalls: [] };
    },
  };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-07T18:00:00.000Z") },
    domain: "pessoal" as const,
    google: { clientId: null, clientSecret: null, calendarios: {} },
    provider,
  };
  try {
    const end = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Beleza MOAH, obrigado!" });
    assert.equal(end.conversa, "encerrada");
    assert.equal(end.speak, SESSION_FAREWELL);
    assert.deepEqual(end.dialogo, emptyDialogue());
    assert.equal(calls, 0);
    const continued = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Beleza MOAH, obrigado, mas me explica outra coisa." });
    assert.equal(continued.conversa, "aberta");
    assert.equal(calls, 1);
  } finally {
    workspace.cleanup();
  }
});

test("configuração inválida não é tratada como simulador", () => {
  const missing = resolveVoiceModel({}, {});
  assert.equal(missing.provider, null);
  assert.equal(missing.falha?.categoria, "modelo_indisponivel");
  const invalid = resolveVoiceModel({ provider: "openai-compatible" }, {});
  assert.equal(invalid.provider, null);
  assert.equal(invalid.falha?.categoria, "configuracao_invalida");
  assert.equal(invalid.falha?.etapa, "configuracao");
});

test("despedidas naturais encerram mesmo com modelo quebrado e proposta pendente", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
    calls++;
    throw new Error("não deve chamar");
  } };
  const base = { context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() }, domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} }, provider };
  try {
    for (const text of ["Agora não. Obrigado.", "Não preciso mais. Obrigado.", "Obrigado IA", "É só isso!", "Não preciso de mais nada.", "Por hoje é só, obrigado pelo tempo e bom trabalho!", "Valeu pela ajuda, até mais.", "Beleza MOAH, obrigado!", "Obrigado, era isso.", "Não quero mais nada."]) {
      const state = emptyDialogue();
      state.propostaGeral = "Que horas são?";
      state.proposta = { intencao: "review_us", us: "32265" };
      state.aguardandoCidade = true;
      state.turns = [{ papel: "moah", texto: "Precisa de mais alguma coisa?" }];
      const result = await executeDialogueTurn({ ...base, state, text });
      assert.equal(result.conversa, "encerrada", text);
      assert.equal(result.speak, SESSION_FAREWELL, text);
      assert.equal(result.tool, null);
      assert.deepEqual(result.dialogo, emptyDialogue());
    }
    assert.equal(calls, 0);
  } finally { workspace.cleanup(); }
});

test("agradecimento com continuação e negação de encerramento chegam ao modelo", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
    calls++;
    return { provider: "openai-compatible", model: "fixture", content: '{"etapas":[{"tipo":"responder","texto":"Vamos continuar."}]}', toolCalls: [] };
  } };
  const base = { context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() }, domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} }, provider };
  try {
    for (const text of ["Obrigado, agora me explica uma API.", "Não quero encerrar, preciso de outra coisa.", "Como encerrar uma reunião?", "É só isso que você faz?", "Não preciso mais do lembrete, cancele ele.", "Obrigado, mas ainda tenho uma dúvida."]) {
      const result = await executeDialogueTurn({ ...base, state: emptyDialogue(), text });
      assert.equal(result.conversa, "aberta", text);
      assert.equal(result.speak, "Vamos continuar.");
    }
    assert.equal(calls, 6);
  } finally { workspace.cleanup(); }
});

test("contrato inválido fica no diagnóstico e conversa recupera sem menu de comandos", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
    calls++;
    return {
      provider: "openai-compatible",
      model: "fixture",
      content: calls <= 2
        ? "resposta fora do contrato"
        : '{"etapas":[{"tipo":"responder","texto":"Uma API conecta sistemas."}]}',
      toolCalls: [],
    };
  }};

  const base = { context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() }, domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} }, provider };
  try {
    const failed = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Me explica uma API." });
    assert.equal(failed.speak, "Não consegui formular a resposta agora. Podemos tentar de novo?");
    assert.equal(failed.dialogo.falhaModelo, "contrato_invalido");
    assert.equal(failed.conversa, "aberta");
    assert.doesNotMatch(failed.speak!, /conexão|horas|agenda|lembretes/);
    const recovered = await executeDialogueTurn({ ...base, state: failed.dialogo, text: "Pode tentar de novo." });
    assert.equal(recovered.speak, "Uma API conecta sistemas.");
    assert.equal(recovered.dialogo.falhaModelo, null);
  } finally { workspace.cleanup(); }
});
