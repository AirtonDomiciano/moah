import { checks, intents } from "../src/application/conversation/dialogue-intents.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { emptyDialogue, executeDialogueTurn, type VoiceDialogue } from "../src/application/voice/voice-dialogue.js";
import { listJobsByKind } from "../src/application/runtime/jobs.js";
import type { ReviewContext, ReviewExecutor, ReviewTransport } from "../src/application/actions/review-delegation.js";
import { cliWorkspace, runCli, tempDir } from "./helpers.js";

function ready(): ReviewContext {
  return {
    comandoDisponivel: true,
    autenticado: true,
    authAusente: false,
    workspaceConfigurado: true,
    workspaceExiste: true,
    devopsImex: true,
    arquiteturaNaLista: false,
    skillNaCli: true,
    skillForaDaCli: false,
    mcps: ["devops-imex"],
    versao: "fake",
  };
}

function transport(partial: Partial<ReviewTransport>): ReviewTransport {
  return {
    started: true,
    spawnError: null,
    exitCode: 0,
    stdout: "",
    stderr: "",
    timedOut: false,
    cancelled: false,
    ...partial,
  };
}

function envelope(body: unknown): string {
  return `${JSON.stringify({ type: "result", result: JSON.stringify(body) })}\n`;
}

function successBody(execucao: string, us: number): unknown {
  return {
    execucao,
    dominio: "imex",
    us,
    escopo: "analise",
    status: "concluido",
    prs: [],
    resumo: "Análise sintética.",
    evidencias: ["fixture"],
    erro: null,
  };
}

test("a conversa resolve a US, não repete o review e encerra só quando a frase fecha", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  const review = {
    probe: { async inspect() { return ready(); } },
    executor: {
      async run(request) {
        calls += 1;
        return transport({ stdout: envelope(successBody(request.execucao, request.us)) });
      },
    } satisfies ReviewExecutor,
  };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-04T15:00:00.000Z") },
    domain: "imex" as const,
    google: { clientId: null, clientSecret: null, calendarios: {} },
    provider: null,
    review,
  };
  try {
    assert.equal(
      runCli(
        [
          "registrar",
          "atividade",
          "--dominio",
          "imex",
          "--texto",
          "Registro sintético",
          "--acao",
          "Ajustar a US 32265",
        ],
        workspace.env,
      ).status,
      0,
    );
    const asked = await executeDialogueTurn({ ...base, text: "MOAH, faz um code review.", state: emptyDialogue() });
    assert.equal(asked.speak, "Qual é a US?");
    assert.equal(asked.conversa, "aberta");
    assert.equal(calls, 0);

    const reviewed = await executeDialogueTurn({ ...base, text: "32265.", state: asked.dialogo });
    assert.equal(calls, 1);
    assert.match(reviewed.speak ?? "", /Review da US 32265 concluído/);
    assert.match(reviewed.speak ?? "", /Análise sintética/);

    const pending = await executeDialogueTurn({
      ...base,
      text: "E depois veja as pendências dela.",
      state: reviewed.dialogo,
    });
    assert.equal(calls, 1);
    assert.match(pending.speak ?? "", /Pendências da US 32265/);
    assert.match(pending.speak ?? "", /Ajustar a US 32265/);

    const repeated = await executeDialogueTurn({
      ...base,
      text: "faz um code review da US 32265",
      state: pending.dialogo,
    });
    assert.equal(calls, 1);
    assert.match(repeated.speak ?? "", /já registrei/i);

    const another = await executeDialogueTurn({
      ...base,
      text: "Obrigado, agora revisa outra US",
      state: repeated.dialogo,
    });
    assert.equal(another.conversa, "aberta");
    assert.equal(another.speak, "Qual é a US?");
    assert.equal(calls, 1);

    const meeting = await executeDialogueTurn({
      ...base,
      text: "Como encerrar uma reunião?",
      state: emptyDialogue(),
    });
    assert.equal(meeting.conversa, "aberta");
    assert.notEqual(meeting.speak, "Até depois.");

    const thanks = await executeDialogueTurn({
      ...base,
      text: "Obrigado, era isso.",
      state: reviewed.dialogo,
    });
    assert.equal(thanks.conversa, "encerrada");
    assert.equal(thanks.speak, "Até depois.");
    assert.equal(thanks.dialogo.us, null);
    assert.deepEqual(thanks.dialogo.turns, []);

    const refused = await executeDialogueTurn({
      ...base,
      text: "não, obrigado",
      state: another.dialogo,
    });
    assert.equal(refused.conversa, "encerrada");
    assert.equal(refused.speak, "Até depois.");
    assert.equal(calls, 1);
  } finally {
    workspace.cleanup();
  }
});

test("encerrar a conversa não cancela o lembrete já gravado", async () => {
  const workspace = cliWorkspace();
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-04T15:00:00.000Z") },
    domain: "pessoal" as const,
    google: { clientId: null, clientSecret: null, calendarios: {} },
    provider: null,
    review: null,
  };
  try {
    const created = await executeDialogueTurn({
      ...base,
      text: "Me lembra de beber água daqui a dois minutos.",
      state: emptyDialogue(),
    });
    assert.match(created.speak ?? "", /Lembrete criado/);
    const before = listJobsByKind(workspace.dataDir, "lembrete_local").filter((job) => job.state === "pendente");
    assert.equal(before.length, 1);
    const closed = await executeDialogueTurn({
      ...base,
      text: "Valeu, pode encerrar.",
      state: created.dialogo,
    });
    assert.equal(closed.conversa, "encerrada");
    assert.equal(closed.dialogo.turns.length, 0);
    const after = listJobsByKind(workspace.dataDir, "lembrete_local").filter((job) => job.state === "pendente");
    assert.equal(after.length, 1);
    assert.equal(after[0]?.id, before[0]?.id);
  } finally {
    workspace.cleanup();
  }
});

test("o pedido de review em outra sessão encaminha só a US ao executor da IMEX", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  try {
    const result = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-04T15:00:00.000Z") },
      domain: "pessoal",
      text: "revisa a US 32265",
      state: emptyDialogue(),
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider: null,
      review: {
        probe: { async inspect() { return ready(); } },
        executor: {
          async run(request) {
            calls += 1;
            assert.equal(request.dominio, "imex");
            assert.equal(request.us, 32265);
            return transport({ stdout: envelope(successBody(request.execucao, request.us)) });
          },
        },
      },
    });
    assert.equal(calls, 1);
    assert.match(result.speak ?? "", /Review da US 32265 concluído/);
    assert.equal(result.tool, "review_us");
    assert.equal(result.conversa, "aberta");
  } finally {
    workspace.cleanup();
  }
});

test("fala incerta pede confirmação e só então encaminha o review", async () => {
  const workspace = cliWorkspace();
  const seen: number[] = [];
  const review = {
    probe: { async inspect() { return ready(); } },
    executor: {
      async run(request) {
        seen.push(request.us);
        return transport({ stdout: envelope(successBody(request.execucao, request.us)) });
      },
    } satisfies ReviewExecutor,
  };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-07T15:00:00.000Z") },
    domain: "imex" as const,
    google: { clientId: null, clientSecret: null, calendarios: {} },
    provider: null,
    review,
  };
  try {
    const asked = await executeDialogueTurn({ ...base, text: "Moa, Fisqua de review da US32265.", state: emptyDialogue() });
    assert.equal(asked.speak, "Airton, você quer que eu faça o code review da US 32265?");
    assert.equal(asked.dialogo.proposta?.us, "32265");
    assert.equal(seen.length, 0);
    assert.equal(asked.speak?.includes("Fisqua"), false);

    const otherVerb = await executeDialogueTurn({ ...base, text: "Xispa o review da US 41002", state: emptyDialogue() });
    assert.equal(otherVerb.speak, "Airton, você quer que eu faça o code review da US 41002?");
    assert.equal(seen.length, 0);

    const misspelled = await executeDialogueTurn({ ...base, text: "feska o reviu da US 1008", state: emptyDialogue() });
    assert.equal(misspelled.speak, "Airton, você quer que eu faça o code review da US 1008?");
    assert.equal(seen.length, 0);

    const named = await executeDialogueTurn({ ...base, text: "a US 32291", state: emptyDialogue() });
    assert.equal(named.speak, "Não entendi o que você quer com a US 32291.");
    const follow = await executeDialogueTurn({ ...base, text: "fisqua o review dela", state: named.dialogo });
    assert.equal(follow.speak, "Airton, você quer que eu faça o code review da US 32291?");
    assert.equal(seen.length, 0);

    const vague = await executeDialogueTurn({ ...base, text: "Fisqua da US 32265", state: emptyDialogue() });
    assert.equal(vague.speak, "Não entendi o que você quer com a US 32265.");
    assert.equal(vague.speak?.includes("code review"), false);
    assert.equal(vague.dialogo.proposta, null);

    const ambiguous = await executeDialogueTurn({ ...base, text: "talvez", state: asked.dialogo });
    assert.equal(ambiguous.speak, "Não entendi. Você quer que eu faça o code review da US 32265?");
    assert.equal(seen.length, 0);
    assert.equal(ambiguous.dialogo.proposta?.us, "32265");

    const confirmed = await executeDialogueTurn({ ...base, text: "Isso.", state: ambiguous.dialogo });
    assert.deepEqual(seen, [32265]);
    assert.match(confirmed.speak ?? "", /Review da US 32265 concluído/);
    assert.equal(confirmed.dialogo.proposta, null);

    const again = await executeDialogueTurn({ ...base, text: "Moa, blz reviu da US 32270.", state: emptyDialogue() });
    assert.equal(again.speak, "Airton, você quer que eu faça o code review da US 32270?");
    const corrected = await executeDialogueTurn({ ...base, text: "Não, é a 32266.", state: again.dialogo });
    assert.deepEqual(seen, [32265]);
    assert.equal(corrected.dialogo.proposta?.us, "32266");
    const approved = await executeDialogueTurn({ ...base, text: "Isso.", state: corrected.dialogo });
    assert.deepEqual(seen, [32265, 32266]);
    assert.match(approved.speak ?? "", /Review da US 32266 concluído/);

    const offered = await executeDialogueTurn({ ...base, text: "kispa o review da US 32280", state: emptyDialogue() });
    assert.equal(offered.speak, "Airton, você quer que eu faça o code review da US 32280?");
    const refused = await executeDialogueTurn({ ...base, text: "não", state: offered.dialogo });
    assert.equal(refused.speak, "Tudo bem.");
    assert.equal(refused.dialogo.proposta, null);
    assert.equal(seen.length, 2);

    const pending = await executeDialogueTurn({ ...base, text: "Xispa o review da US 32281", state: emptyDialogue() });
    const changed = await executeDialogueTurn({ ...base, text: "que horas são?", state: pending.dialogo });
    assert.match(changed.speak ?? "", /horas/);
    assert.equal(changed.speak?.includes("code review"), false);
    assert.equal(changed.dialogo.proposta, null);
    assert.equal(seen.length, 2);

    const short = await executeDialogueTurn({ ...base, text: "feska o reviu da US 32290", state: emptyDialogue() });
    const done = await executeDialogueTurn({ ...base, text: "pode fazer", state: short.dialogo });
    assert.deepEqual(seen.at(-1), 32290);
    assert.match(done.speak ?? "", /Review da US 32290 concluído/);
  } finally {
    workspace.cleanup();
  }
});

test("pedido explícito usa interpretação e verificação sem pedir nova confirmação ao usuário", async () => {
  const workspace = cliWorkspace();
  let modelCalls = 0;
  let reviews = 0;
  try {
    const result = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-07T15:00:00.000Z") },
      domain: "imex",
      text: "Faça o review da US 32265",
      state: emptyDialogue(),
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider: {
        id: "simulator",
        model: "teste",
        async complete(request) {
          modelCalls += 1;
          const intencao = request.responseSchema?.name === "moah_check" ? checks[0] : intents.review;
          return { provider: "simulator", model: "teste", content: JSON.stringify({ intencao }), toolCalls: [] };
        },
      },
      review: {
        probe: { async inspect() { return ready(); } },
        executor: {
          async run(request) {
            reviews += 1;
            return transport({ stdout: envelope(successBody(request.execucao, request.us)) });
          },
        } satisfies ReviewExecutor,
      },
    });
    assert.equal(modelCalls, 2);
    assert.equal(reviews, 1);
    assert.match(result.speak ?? "", /Review da US 32265 concluído/);
    assert.equal(result.speak?.includes("você quer"), false);
  } finally {
    workspace.cleanup();
  }
});

test("relógio exato usa caminho determinístico, encerra propostas antigas e mantém a sessão", async () => {
  const workspace = cliWorkspace();
  let modelCalls = 0;
  const state = emptyDialogue();
  state.assunto = "review";
  state.turns = [
    { papel: "usuario", texto: "Quais reuniões tenho hoje?" },
    { papel: "moah", texto: "Não encontrei reuniões para hoje." },
  ];
  state.proposta = { intencao: "review_us", us: "32265" };
  state.propostaGeral = "consultar agenda";
  state.esclarecimento = { pergunta: "Você confirma consultar a agenda?", hipotese: null };
  try {
    const result = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-12T15:04:00.000Z") },
      domain: "imex",
      text: "MOAH, que horas são?",
      state,
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider: {
        id: "openai-compatible",
        model: "fixture",
        async complete() {
          modelCalls += 1;
          throw new Error("o atalho do relógio não deveria consultar o modelo");
        },
      },
    });

    assert.equal(modelCalls, 0);
    assert.match(result.speak ?? "", /12 horas e 4 minutos/);
    assert.equal(result.dialogo.proposta, null);
    assert.equal(result.dialogo.propostaGeral ?? null, null);
    assert.equal(result.dialogo.esclarecimento, null);
    assert.equal(result.dialogo.assunto, null);
    assert.deepEqual(result.dialogo.turns.slice(0, 2), state.turns);
    assert.equal(result.conversa, "aberta");
  } finally {
    workspace.cleanup();
  }
});

test("atalho do relógio não captura frases compostas", async () => {
  const workspace = cliWorkspace();
  let modelCalls = 0;
  try {
    const result = await executeDialogueTurn({
      context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-12T15:04:00.000Z") },
      domain: "pessoal",
      text: "Que horas são e me explica o que é uma API?",
      state: emptyDialogue(),
      google: { clientId: null, clientSecret: null, calendarios: {} },
      provider: {
        id: "openai-compatible",
        model: "fixture",
        async complete() {
          modelCalls += 1;
          return { provider: "openai-compatible", model: "fixture", content: '{"kind":"reply","text":"Uma API é um contrato entre programas."}', toolCalls: [] };
        },
      },
    });

    assert.equal(modelCalls, 1);
    assert.equal(result.speak, "Uma API é um contrato entre programas.");
  } finally {
    workspace.cleanup();
  }
});

test("o modelo não executa review se inventar intenção, número ou explicação", async () => {
  const workspace = cliWorkspace();
  let reviews = 0;
  const review = {
    probe: { async inspect() { return ready(); } },
    executor: {
      async run(request) {
        reviews += 1;
        return transport({ stdout: envelope(successBody(request.execucao, request.us)) });
      },
    } satisfies ReviewExecutor,
  };
  const base = {
    context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-07T15:00:00.000Z") },
    domain: "imex" as const,
    google: { clientId: null, clientSecret: null, calendarios: {} },
    review,
    state: emptyDialogue(),
  };
  try {
    const explained = await executeDialogueTurn({
      ...base,
      text: "Moa, Fisqua de review da US32265.",
      provider: {
        id: "simulator",
        model: "teste",
        complete() {
          return Promise.resolve({
            provider: "simulator" as const,
            model: "teste",
            content: 'Interpretei fisqua como faça. {"intencao":"review_us","us":"32265","confianca":"clara"}',
            toolCalls: [],
          });
        },
      },
    });
    assert.equal(explained.status, "unavailable");
    assert.equal(explained.dialogo.delegacaoPendente ?? null, null);
    assert.equal(explained.speak?.includes("fisqua"), false);
    assert.equal(explained.speak?.includes("Interpretei"), false);
    assert.equal(reviews, 0);

    const invented = await executeDialogueTurn({
      ...base,
      text: "Moa, Fisqua de review da US32265.",
      provider: {
        id: "simulator",
        model: "teste",
        complete() {
          return Promise.resolve({
            provider: "simulator" as const,
            model: "teste",
            content: '{"intencao":"review_us","us":"99999","confianca":"clara"}',
            toolCalls: [],
          });
        },
      },
    });
    assert.equal(invented.status, "unavailable");
    assert.equal(invented.dialogo.delegacaoPendente ?? null, null);
    assert.equal(invented.speak?.includes("99999"), false);
    assert.equal(reviews, 0);

    const foreign = await executeDialogueTurn({
      ...base,
      text: "Moa, Fisqua de review da US32265.",
      provider: {
        id: "simulator",
        model: "teste",
        complete() {
          return Promise.resolve({
            provider: "simulator" as const,
            model: "teste",
            content: '{"intencao":"formatar_disco","us":"32265","confianca":"clara"}',
            toolCalls: [],
          });
        },
      },
    });
    assert.equal(foreign.status, "unavailable");
    assert.equal(foreign.dialogo.delegacaoPendente ?? null, null);
    assert.equal(foreign.speak?.includes("code review"), false);
    assert.equal(reviews, 0);

    const confirmed = await executeDialogueTurn({
      ...base,
      text: "sim",
      state: explained.dialogo,
      provider: null,
    });
    assert.equal(reviews, 0);
    assert.equal(confirmed.tool, null);
  } finally {
    workspace.cleanup();
  }
});

test("a CLI guarda e apaga o contexto temporário do diálogo", () => {
  const workspace = cliWorkspace();
  const files = tempDir("moah-dialogo-");
  const file = path.join(files.dir, "sessao.json");
  try {
    for (const closing of ["Pode descansar.", "Agora não. Obrigado.", "Não preciso mais. Obrigado."]) {
      const heard = runCli(["voz", "pedido", "--texto", "que horas são", "--dialogo", file], workspace.env);
      assert.equal(heard.status, 0);
      const body = JSON.parse(heard.stdout) as { speak: string; conversa: string };
      assert.equal(body.conversa, "aberta");
      assert.match(body.speak, /hora/);
      const saved = JSON.parse(fs.readFileSync(file, "utf8")) as VoiceDialogue;
      assert.ok(saved.turns.length >= 2);
      const closed = runCli(["voz", "pedido", "--texto", closing, "--dialogo", file], workspace.env);
      assert.equal(closed.status, 0);
      const end = JSON.parse(closed.stdout) as { speak: string; conversa: string };
      assert.equal(end.conversa, "encerrada");
      assert.equal(end.speak, "Até depois.");
      const cleared = JSON.parse(fs.readFileSync(file, "utf8")) as VoiceDialogue;
      assert.deepEqual(cleared.turns, []);
      assert.equal(cleared.us, null);
    }
  } finally {
    workspace.cleanup();
    files.cleanup();
  }
});
