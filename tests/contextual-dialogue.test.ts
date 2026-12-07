import assert from "node:assert/strict";
import test from "node:test";
import { emptyDialogue, executeDialogueTurn } from "../src/application/voice-dialogue.js";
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

test("proposta de lembrete só executa após confirmação e não repete na pergunta seguinte", async () => {
  const workspace = cliWorkspace();
  let calls = 0;
  const provider: LlmProvider = { id: "openai-compatible", model: "fixture", async complete() {
    calls++;
    return { provider: "openai-compatible", model: "fixture", content: JSON.stringify(calls === 1 ? { kind: "request", action: "reminder", value: "Me lembra de beber água daqui a dois minutos" } : { kind: "reply", text: "Você pediu um lembrete de água." }), toolCalls: [] };
  } };
  const base = { context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() }, domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} }, provider };
  try {
    const proposed = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "Me avisa de beber água em dois minutos" });
    assert.equal(proposed.tool, null);
    assert.ok(proposed.dialogo.propostaGeral);
    const confirmed = await executeDialogueTurn({ ...base, state: proposed.dialogo, text: "isso" });
    assert.match(confirmed.speak!, /Lembrete criado/);
    assert.equal(calls, 1);
    const why = await executeDialogueTurn({ ...base, state: confirmed.dialogo, text: "por quê?" });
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
