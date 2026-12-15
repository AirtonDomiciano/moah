import { intents } from "../src/application/conversation/dialogue-intents.js";
import assert from "node:assert/strict";
import test from "node:test";
import { answerWeather, weatherIsFresh } from "../src/application/agenda/weather-dialogue.js";
import { emptyDialogue, executeDialogueTurn, readDialogueFile, writeDialogueFile } from "../src/application/voice/voice-dialogue.js";
import type { LlmProvider, LlmCompletionRequest } from "../src/domain/llm.js";
import { cliWorkspace } from "./helpers.js";
import path from "node:path";

const now = new Date("2026-12-07T18:00:00Z");
const forecast = { daily: { time: ["2026-12-07", "2026-12-08"], temperature_2m_min: [15, 16], temperature_2m_max: [25, 26], precipitation_probability_max: [10, 70] } };
function weatherFetch(urls: string[], options: { ambiguous?: boolean; nullRain?: boolean; airport?: boolean } = {}): typeof fetch {
  return (async (url: URL | string | Request) => {
    const target = String(url);
    urls.push(target);
    const place = { name: "Cidade Sintética", admin1: "Paraná", latitude: -25, longitude: -52 };
    const body = target.includes("geocoding-api")
      ? { results: options.ambiguous ? [place, { ...place, admin1: "São Paulo" }] : options.airport ? [place, { ...place, name: "Aeroporto de Cidade Sintética" }] : [place] }
      : options.nullRain ? { daily: { ...forecast.daily, precipitation_probability_max: [null, null] } } : forecast;
    return new Response(JSON.stringify(body));
  }) as typeof fetch;
}

test("chamada, previsão, comentário sobre corrida, agradecimento com continuação e despedida", async () => {
  const w = cliWorkspace();
  const calls: LlmCompletionRequest[] = [];
  const urls: string[] = [];
  const script = [
    { kind: "reply", text: "Com essa previsão de 10% de chance de chuva, dá para planejar a corrida. Qual horário você tem em mente?" },
    { kind: "reply", text: "Podemos conversar sobre isso também." },
    { kind: "end", text: "Até depois, Airton!" },
  ];
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete(r) {
    if (r.responseSchema?.name === "moah_intent") return { provider: "openai-compatible" as const, model: "fixture", content: JSON.stringify({ intencao: intents.general }), toolCalls: [] };
    calls.push(r);
    return { provider: "openai-compatible", model: "fixture", content: JSON.stringify(script.shift()), toolCalls: [] };
  } };
  const base = { context: { dataDir: w.dataDir, timeZone: "America/Sao_Paulo", now: () => now }, domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} }, provider, fetchImpl: weatherFetch(urls) };
  try {
    const wake = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "MOAH!" });
    assert.equal(wake.conversa, "aberta");
    const ask = await executeDialogueTurn({ ...base, state: wake.dialogo, text: "Vai chover hoje?" });
    assert.equal(ask.dialogo.aguardandoCidade, true);
    assert.equal(urls.length, 0);
    const weather = await executeDialogueTurn({ ...base, state: ask.dialogo, text: "Cidade Sintética, PR" });
    assert.match(weather.speak!, /10%/);
    assert.equal(weather.tool, "consultar_clima");
    assert.equal(urls.length, 2);
    const file = path.join(w.dataDir, "dialogo.json");
    writeDialogueFile(file, weather.dialogo);
    const persisted = readDialogueFile(file);
    assert.equal(persisted.clima?.dia, "2026-12-07");
    const run = await executeDialogueTurn({ ...base, state: persisted, text: "Beleza, estou pensando em correr hoje." });
    assert.match(run.speak!, /corrida/);
    assert.equal(run.conversa, "aberta");
    assert.equal(urls.length, 2);
    const payload = JSON.parse(calls[0]!.messages.at(-1)!.content) as Record<string, unknown>;
    assert.equal(payload.fuso, "America/Sao_Paulo");
    assert.match(JSON.stringify(payload.climaConsultado), /10%/);
    assert.equal(calls[0]!.messages.some(m => m.content.includes("chance máxima de chuva")), true);
    const continuation = await executeDialogueTurn({ ...base, state: run.dialogo, text: "Obrigado, mas me explica outra coisa." });
    assert.equal(continuation.conversa, "aberta");
    const end = await executeDialogueTurn({ ...base, state: continuation.dialogo, text: "Beleza MOAH, obrigado!" });
    assert.equal(end.conversa, "encerrada");
    assert.deepEqual(end.dialogo, emptyDialogue());
    assert.equal(urls.some(url => /corrida|obrigado|dominio|historico/i.test(url)), false);
  } finally { w.cleanup(); }
});

test("amanhã preserva o dia enquanto esclarece a cidade; cidade configurada dispensa pergunta", async () => {
  const w = cliWorkspace();
  const urls: string[] = [];
  const base = { context: { dataDir: w.dataDir, timeZone: "America/Sao_Paulo", now: () => now }, domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} }, provider: null, fetchImpl: weatherFetch(urls) };
  try {
    const ask = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Vai chover amanhã?" });
    const answer = await executeDialogueTurn({ ...base, state: ask.dialogo, text: "Cidade Sintética, PR" });
    assert.match(answer.speak!, /70%/);
    assert.equal(answer.dialogo.clima?.dia, "2026-12-08");
    const configured = await executeDialogueTurn({ ...base, cidadeClima: "Cidade Sintética, PR", state: emptyDialogue(), text: "Vai chover hoje?" });
    assert.match(configured.speak!, /10%/);
    assert.equal(configured.dialogo.aguardandoCidade, false);
    const goodbye = await executeDialogueTurn({ ...base, state: ask.dialogo, text: "Pode descansar." });
    assert.equal(goodbye.conversa, "encerrada");
  } finally { w.cleanup(); }
});

test("ambiguidade, falta de previsão e rede não inventam condição favorável", async () => {
  for (const fetchImpl of [weatherFetch([], { ambiguous: true }), weatherFetch([], { nullRain: true }), (async () => { throw new Error("secret transport"); }) as typeof fetch]) {
    const result = await answerWeather({ cidade: "Cidade Sintética", day: 0, now, fetchImpl });
    assert.equal(result.snapshot, null);
    assert.equal(result.result.tool, null);
    assert.equal(result.result.speak?.includes("secret"), false);
    assert.equal(result.result.speak?.includes("10%"), false);
  }
});

test("previsão expirada não é evidência atual no contexto e é retirada do histórico enviado", async () => {
  const w = cliWorkspace();
  const state = emptyDialogue();
  const stale = { cidade: "Cidade Sintética", cidadeConsulta: "Cidade Sintética", dia: "2026-12-07", consultadoEm: "2026-12-07T17:00:00Z", resumo: "Chance de chuva de 10%." };
  state.clima = stale;
  state.turns = [{ papel: "moah", texto: stale.resumo }];
  let seen: LlmCompletionRequest | undefined;
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete(r) {
    if (r.responseSchema?.name === "moah_intent") return { provider: "openai-compatible" as const, model: "fixture", content: JSON.stringify({ intencao: intents.general }), toolCalls: [] };
    seen = r;
    return { provider: "openai-compatible", model: "fixture", content: '{"kind":"reply","text":"Preciso consultar uma previsão recente."}', toolCalls: [] };
  } };
  try {
    assert.equal(weatherIsFresh(stale, now), false);
    await executeDialogueTurn({ context: { dataDir: w.dataDir, timeZone: "America/Sao_Paulo", now: () => now }, domain: "pessoal", google: { clientId: null, clientSecret: null, calendarios: {} }, provider, state, text: "E a corrida?" });
    assert.equal(JSON.parse(seen!.messages.at(-1)!.content).climaConsultado, undefined);
    assert.equal(seen!.messages.some(m => m.content === stale.resumo), false);
  } finally { w.cleanup(); }
});


test("cidade exata não fica presa em esclarecimento por um aeroporto de nome parecido", async () => {
  const urls: string[] = [];
  const response = await answerWeather({ cidade: "Cidade Sintética, PR", day: 0, now, fetchImpl: weatherFetch(urls, { airport: true }) });
  assert.equal(response.needsCity, false);
  assert.equal(response.result.tool, "consultar_clima");
  assert.equal(urls.length, 2);
});

test("negação de clima passa pela conversa sem disparar consulta", async () => {
  const w = cliWorkspace(); let fetches = 0;
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() { return { provider: "openai-compatible", model: "fixture", content: '{"kind":"reply","text":"Tudo bem. Sobre o que você quer conversar?"}', toolCalls: [] }; } };
  try {
    const result = await executeDialogueTurn({ context: { dataDir: w.dataDir, timeZone: "America/Sao_Paulo", now: () => now }, domain: "pessoal", google: { clientId: null, clientSecret: null, calendarios: {} }, provider, cidadeClima: "Pato Branco, PR", fetchImpl: (async () => { fetches++; throw new Error("consulta indevida"); }) as typeof fetch, state: emptyDialogue(), text: "Não consulte o clima agora." });
    assert.equal(result.tool, null);
    assert.equal(fetches, 0);
  } finally { w.cleanup(); }
});

test("continuação amanhã mantém a cidade da conversa em vez de voltar à configuração", async () => {
  const w = cliWorkspace(); const urls: string[] = [];
  const state = emptyDialogue();
  state.clima = { cidade: "Curitiba, PR", cidadeConsulta: "Curitiba, PR", dia: "2026-12-07", consultadoEm: now.toISOString(), resumo: "Previsão sintética de Curitiba." };
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() { return { provider: "openai-compatible", model: "fixture", content: '{"kind":"request","action":"weather","value":""}', toolCalls: [] }; } };
  try {
    const result = await executeDialogueTurn({ context: { dataDir: w.dataDir, timeZone: "America/Sao_Paulo", now: () => now }, domain: "pessoal", google: { clientId: null, clientSecret: null, calendarios: {} }, provider, cidadeClima: "Pato Branco, PR", fetchImpl: weatherFetch(urls), state, text: "E amanhã?" });
    assert.equal(new URL(urls[0]!).searchParams.get("name"), "Curitiba, PR");
    assert.equal(result.dialogo.clima?.dia, "2026-12-08");
  } finally { w.cleanup(); }
});
