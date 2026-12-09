import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { VoiceSession } from "../src/application/voice/voice-session.js";
import { rememberAsk } from "../src/application/voice/voice-memory.js";
import { fixtureWakeDetector, voicePanel, type VoiceSample } from "../src/domain/voice.js";
import { SimulatorProvider } from "../src/infrastructure/llm/simulator.js";
import { cliWorkspace, runCli, tempDir } from "./helpers.js";

test("ativação pelo nome não consulta o modelo e ignora o próprio áudio", async () => {
  let now = 1_000;
  let asked = 0;
  const spoken: string[] = [];
  const session = new VoiceSession(
    {
      detector: fixtureWakeDetector(),
      transcribe: (samples) => (samples.some((sample) => sample.kind === "fala") ? "Onde paramos no Ledger?" : ""),
      ask: async (text) => {
        asked += 1;
        assert.equal(text, "Onde paramos no Ledger?");
        return "Paramos no checkpoint do Ledger.";
      },
    },
    { now: () => now },
  );
  assert.equal(session.enable("indisponivel").microphone, "indisponivel");
  session.push(mic("nome"));
  assert.equal(session.snapshot().phase, "desligado");
  assert.equal(session.snapshot().llmCalls, 0);

  session.enable("disponivel");
  session.push(mic("ruido"));
  session.push(mic("musica"));
  session.push(mic("silencio"));
  session.push({ origin: "assistente", kind: "nome" });
  assert.equal(session.snapshot().phase, "aguardando");
  assert.equal(session.snapshot().llmCalls, 0);

  session.push(mic("nome"));
  assert.equal(session.snapshot().phase, "saudacao");
  assert.deepEqual(session.snapshot().spoken, ["Estou aqui."]);
  session.push(mic("fala"));
  session.push({ origin: "assistente", kind: "fala" });
  assert.equal(session.snapshot().phase, "saudacao");
  session.playbackEnded();
  assert.equal(session.snapshot().phase, "ouvindo");

  now += 4_000;
  session.push(mic("silencio"));
  assert.equal(session.snapshot().phase, "ouvindo");
  assert.equal(asked, 0);
  now += 26_000;
  session.push(mic("silencio"));
  assert.equal(session.snapshot().phase, "aguardando");
  assert.equal(asked, 0);

  session.push(mic("nome"));
  session.playbackEnded();
  session.push(mic("fala"));
  session.push(mic("fim"));
  await session.settled;
  const speaking = session.snapshot();
  assert.equal(speaking.phase, "falando");
  assert.equal(speaking.llmCalls, 1);
  assert.equal(speaking.lastAnswer, "Paramos no checkpoint do Ledger.");
  const before = speaking.detectorCalls;
  session.push(mic("nome"));
  session.push({ origin: "assistente", kind: "nome" });
  assert.equal(session.snapshot().phase, "falando");
  assert.equal(session.snapshot().detectorCalls, before);
  assert.equal(session.snapshot().llmCalls, 1);
  session.interrupt();
  assert.equal(session.snapshot().phase, "aguardando");
  session.playbackEnded();
  assert.equal(session.snapshot().phase, "aguardando");
  spoken.push(...session.snapshot().spoken);
  assert.equal(spoken.filter((line) => line === "Estou aqui.").length, 2);
});

test("MOAH pare encerra o pedido sem consulta e desligar não religa", async () => {
  const session = new VoiceSession(
    {
      detector: fixtureWakeDetector(),
      transcribe: () => "MOAH, pare",
      ask: async () => {
        throw new Error("o modelo não deveria ser chamado");
      },
    },
    { now: () => 0 },
  );
  session.enable("disponivel");
  session.push(mic("nome"));
  session.playbackEnded();
  session.push(mic("fala"));
  session.push(mic("fim"));
  await session.settled;
  assert.equal(session.snapshot().phase, "aguardando");
  assert.equal(session.snapshot().llmCalls, 0);
  session.disable();
  session.push(mic("nome"));
  assert.equal(session.snapshot().phase, "desligado");
  assert.equal(session.snapshot().microphone, "liberado");
  assert.equal(session.snapshot().listening, false);
  const panel = voicePanel(session.snapshot());
  assert.equal(panel.status, "Escuta desligada");
  assert.equal(panel.canEnable, true);
  assert.equal(panel.canDisable, false);
});

test("a fala que começa antes dos 30 s continua depois do limite", async () => {
  let now = 0;
  const session = new VoiceSession(
    {
      detector: fixtureWakeDetector(),
      transcribe: () => "Onde paramos no Ledger?",
      ask: async () => "ok",
      limits: { noSpeechMs: 30_000, silenceAfterSpeechMs: 700, maxListenMs: 1_000, maxSamples: 8 },
    },
    { now: () => now },
  );
  session.enable("disponivel");
  session.push(mic("nome"));
  session.playbackEnded();
  now = 29_000;
  session.push(mic("silencio"));
  assert.equal(session.snapshot().phase, "ouvindo");
  session.push(mic("fala"));
  now = 40_000;
  session.push(mic("fala"));
  assert.equal(session.snapshot().phase, "ouvindo");
  assert.equal(session.snapshot().llmCalls, 0);
  now = 40_700;
  session.push(mic("silencio"));
  await session.settled;
  assert.equal(session.snapshot().phase, "falando");
  assert.equal(session.snapshot().llmCalls, 1);
});

test("a pergunta fala com a memória de leitura e não cria tarefa", async () => {
  const workspace = cliWorkspace();
  try {
    const saved = runCli(
      ["checkpoint", "--dominio", "pessoal", "--projeto", "Ledger", "--resumo", "Retomar a revisão do Ledger"],
      workspace.env,
    );
    assert.equal(saved.status, 0);
    const session = new VoiceSession(
      {
        detector: fixtureWakeDetector(),
        transcribe: () => "Onde paramos no Ledger?",
        ask: rememberAsk(
          { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-11-03T15:00:00.000Z") },
          "pessoal",
          "Ledger",
          new SimulatorProvider(),
          4,
        ),
      },
      { now: () => 0 },
    );
    session.enable("disponivel");
    session.push(mic("nome"));
    assert.equal(session.snapshot().llmCalls, 0);
    session.playbackEnded();
    session.push(mic("fala"));
    session.push(mic("fim"));
    await session.settled;
    assert.match(session.snapshot().lastAnswer ?? "", /Retomar a revisão do Ledger/);
    assert.match(session.snapshot().lastAnswer ?? "", /Simulação/);
    const health = runCli(["servico", "saude"], workspace.env);
    assert.match(health.stdout, /"pendente": 0/);
  } finally {
    workspace.cleanup();
  }
});

test("silêncio, falha de transcrição e falha de execução mantêm a sessão", async () => {
  const vazio = new VoiceSession(
    {
      detector: fixtureWakeDetector(),
      transcribe: () => "   ",
      ask: async () => {
        throw new Error("não deveria consultar");
      },
    },
    { now: () => 0 },
  );
  vazio.enable("disponivel");
  vazio.push(mic("nome"));
  vazio.playbackEnded();
  vazio.push(mic("fala"));
  vazio.push(mic("fim"));
  await vazio.settled;
  assert.equal(vazio.snapshot().phase, "ouvindo");
  assert.equal(vazio.snapshot().llmCalls, 0);

  const falhaTexto = new VoiceSession(
    {
      detector: fixtureWakeDetector(),
      transcribe: () => {
        throw new Error("stt");
      },
      ask: async () => "não",
    },
    { now: () => 0 },
  );
  falhaTexto.enable("disponivel");
  falhaTexto.push(mic("nome"));
  falhaTexto.playbackEnded();
  falhaTexto.push(mic("fala"));
  falhaTexto.push(mic("fim"));
  await falhaTexto.settled;
  assert.equal(falhaTexto.snapshot().phase, "ouvindo");
  assert.equal(falhaTexto.snapshot().llmCalls, 0);

  const falhaExecucao = new VoiceSession(
    {
      detector: fixtureWakeDetector(),
      transcribe: () => "que horas são",
      ask: async () => {
        throw new Error("consulta");
      },
    },
    { now: () => 0 },
  );
  falhaExecucao.enable("disponivel");
  falhaExecucao.push(mic("nome"));
  falhaExecucao.playbackEnded();
  falhaExecucao.push(mic("fala"));
  falhaExecucao.push(mic("fim"));
  await falhaExecucao.settled;
  assert.equal(falhaExecucao.snapshot().phase, "ouvindo");
  assert.equal(falhaExecucao.snapshot().llmCalls, 1);
  assert.equal(falhaExecucao.snapshot().lastAnswer, null);
});

test("roteiro simulado não abre o microfone", async () => {
  const workspace = cliWorkspace();
  const files = tempDir("moah-voz-");
  try {
    const script = path.join(files.dir, "roteiro.json");
    fs.writeFileSync(
      script,
      JSON.stringify({
        simulacao: true,
        transcricao: "Onde paramos no Ledger?",
        resposta: "Resposta sintética.",
        passos: [
          { habilitar: "disponivel" },
          { amostra: { origin: "microfone", kind: "nome" } },
          { playback: true },
          { amostra: { origin: "microfone", kind: "fala" } },
          { amostra: { origin: "microfone", kind: "fim" } },
        ],
      }),
    );
    const closed = runCli(["voz", "microfone"], workspace.env);
    assert.equal(closed.status, 3);
    assert.match(closed.stderr, /permanece desligada/);
    const simulated = runCli(["voz", "simular", "--roteiro", script], workspace.env);
    assert.equal(simulated.status, 0);
    assert.match(simulated.stdout, /"simulacao": true/);
    assert.match(simulated.stdout, /"detectorConfirmado": false/);
    assert.match(simulated.stdout, /Aguardando o nome|Falando|Ouvindo o pedido|Consultando a memória/);
  } finally {
    workspace.cleanup();
    files.cleanup();
  }
});

test("a sessão continua sem novo MOAH e o silêncio curto não a encerra", async () => {
  let now = 0;
  const textos = ["que horas são", "que horas são de novo"];
  const ouvidos: string[] = [];
  const session = new VoiceSession(
    {
      detector: fixtureWakeDetector(),
      transcribe: () => textos.shift() ?? "",
      ask: async (text) => {
        ouvidos.push(text);
        return "São dez horas.";
      },
      limits: { noSpeechMs: 30_000, silenceAfterSpeechMs: 700, maxListenMs: 1_000, maxSamples: 8 },
    },
    { now: () => now },
  );
  session.enable("disponivel");
  session.push(mic("nome"));
  session.playbackEnded();
  now = 20_000;
  session.push(mic("ruido"));
  session.push(mic("silencio"));
  assert.equal(session.snapshot().phase, "ouvindo");
  session.push(mic("fala"));
  session.push(mic("fim"));
  await session.settled;
  assert.equal(session.snapshot().phase, "falando");
  session.playbackEnded();
  assert.equal(session.snapshot().phase, "ouvindo");
  session.push(mic("fala"));
  session.push(mic("fim"));
  await session.settled;
  assert.deepEqual(ouvidos, ["que horas são", "que horas são de novo"]);
  assert.equal(session.snapshot().detectorCalls, 1);
});

test("ferramenta demorada não expira a sessão e o encerramento limpa o contexto", async () => {
  let now = 0;
  let release: (value: string) => void = () => undefined;
  const pending = new Promise<string>((resolve) => {
    release = resolve;
  });
  const textos = ["faz um code review", "32265", "Obrigado, era isso."];
  const ouvidos: string[] = [];
  const session = new VoiceSession(
    {
      detector: fixtureWakeDetector(),
      transcribe: () => textos.shift() ?? "",
      ask: async (text) => {
        ouvidos.push(text);
        return pending;
      },
      limits: { noSpeechMs: 30_000, silenceAfterSpeechMs: 700, maxListenMs: 1_000, maxSamples: 8 },
    },
    { now: () => now },
  );
  session.enable("disponivel");
  session.push(mic("nome"));
  session.playbackEnded();
  session.push(mic("fala"));
  session.push(mic("fim"));
  await session.settled;
  assert.equal(session.snapshot().phase, "falando");
  assert.equal(session.snapshot().lastAnswer, "Qual é a US?");
  assert.deepEqual(ouvidos, []);
  session.playbackEnded();
  session.push(mic("fala"));
  session.push(mic("fim"));
  await Promise.resolve();
  assert.equal(session.snapshot().phase, "executando");
  now = 90_000;
  session.tick();
  assert.equal(session.snapshot().phase, "executando");
  release("Review da US 32265 concluído.");
  await session.settled;
  assert.equal(session.snapshot().phase, "falando");
  session.playbackEnded();
  assert.equal(session.snapshot().phase, "ouvindo");
  session.push(mic("fala"));
  session.push(mic("fim"));
  await session.settled;
  assert.equal(session.snapshot().lastAnswer, "Até depois.");
  assert.deepEqual(ouvidos, ["revisar a US 32265"]);
  session.playbackEnded();
  assert.equal(session.snapshot().phase, "aguardando");
  session.push(mic("nome"));
  session.playbackEnded();
  textos.push("faz um code review");
  session.push(mic("fala"));
  session.push(mic("fim"));
  await session.settled;
  assert.equal(session.snapshot().lastAnswer, "Qual é a US?");
  assert.deepEqual(ouvidos, ["revisar a US 32265"]);
});

function mic(kind: VoiceSample["kind"]): VoiceSample {
  return { origin: "microfone", kind };
}
