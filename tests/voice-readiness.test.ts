import { intents } from "../src/application/conversation/dialogue-intents.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { voiceReadiness } from "../src/bootstrap/voice-readiness.js";
import { emptyDialogue, executeDialogueTurn } from "../src/application/voice/voice-dialogue.js";
import { OpenAiCompatibleProvider } from "../src/infrastructure/llm/openai-compatible.js";
import { DIALOGUE_SCHEMA } from "../src/application/conversation/dialogue-interpreter.js";
import { LlmProviderError } from "../src/domain/llm.js";
import { cliWorkspace, runCli } from "./helpers.js";

const model = "qwen3.5:9b";
const good = { choices: [{ message: { content: '{"etapas":[{"tipo":"responder","texto":"Posso conversar e consultar capacidades disponíveis."}]}' } }] };
const configured = { provider: "openai-compatible", baseUrl: "http://127.0.0.1:11434/v1", model, timeoutMs: 120_000 };

function fakeFetch(options: { status?: number; content?: unknown; noModels?: boolean; failure?: string } = {}, seen: string[] = []): typeof fetch {
  return (async (url, init) => {
    seen.push(String(url));
    if (options.failure) throw new DOMException("segredo-sintetico", options.failure);
    if (String(url).endsWith("/api/tags")) return new Response(JSON.stringify({ models: options.noModels ? [] : [{ name: model }] }));
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    assert.deepEqual(body.response_format, { type: "json_schema", json_schema: { ...DIALOGUE_SCHEMA, strict: true } });
    assert.equal(body.reasoning_effort, "none");
    return new Response(JSON.stringify(options.content ?? good), { status: options.status ?? 200 });
  }) as typeof fetch;
}

test("causa original: configuração sem llm é identificada antes da escuta, sem falsa inferência", async () => {
  const w = cliWorkspace(); let calls = 0;
  try {
    const result = await voiceReadiness({ configDir: w.configDir, env: {}, fetchImpl: (async () => { calls++; throw new Error("não deveria consultar"); }) as typeof fetch });
    assert.equal(result.pronto, false);
    assert.equal(result.categoria, "modelo_indisponivel");
    assert.equal(calls, 0);
    const cli = runCli(["voz", "uso"], { ...w.env, MOAH_LLM_PROVIDER: "", MOAH_LLM_BASE_URL: "", MOAH_LLM_MODEL: "" });
    assert.equal(cli.status, 3);
    assert.match(cli.stderr, /preparar-local.sh/);
    assert.equal(cli.stdout.includes("escuta limiar"), false);
  } finally { w.cleanup(); }
});

test("preparação liga o modelo instalado, valida o contrato e preserva configuração e backup", async () => {
  const w = cliWorkspace();
  const file = path.join(w.configDir, "config.json");
  const original = JSON.stringify({ timezone: "America/Sao_Paulo", voz: { sintese: "faber" }, google: { clientId: "cliente-sintetico", clientSecret: "segredo-sintetico" } });
  fs.writeFileSync(file, original);
  const seen: string[] = [];
  try {
    const prepared = await voiceReadiness({ configDir: w.configDir, env: {}, preparar: true, fetchImpl: fakeFetch({}, seen) });
    assert.equal(prepared.pronto, true);
    assert.equal(prepared.configuracaoSalva, true);
    assert.equal(prepared.modelo, model);
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(saved.voz.sintese, "faber");
    assert.equal(saved.google.clientSecret, "segredo-sintetico");
    assert.deepEqual(saved.llm, { ...configured, modelsDir: "/media/projetos/models/ollama" });
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    const backup = fs.readdirSync(w.configDir).find(name => name.includes("before-llm"));
    assert.ok(backup);
    assert.equal(fs.readFileSync(path.join(w.configDir, backup), "utf8"), original);
    assert.equal(JSON.stringify(prepared).includes("segredo"), false);
    const ready = await voiceReadiness({ configDir: w.configDir, env: {}, fetchImpl: fakeFetch({}, seen) });
    assert.equal(ready.pronto, true);
    assert.equal(ready.configuracaoSalva, false);
    assert.equal(seen.filter(url => url.endsWith("/api/tags")).length, 1);
  } finally { w.cleanup(); }
});

test("sem runtime, sem pesos ou com contrato inválido a preparação não grava sucesso", async () => {
  for (const options of [{ failure: "TypeError" }, { noModels: true }, { content: { choices: [{ message: { content: "fora do JSON" } }] } }, { content: { choices: [{ message: { content: '{"kind":"request","action":"reminder","value":"Me lembra de água daqui a um minuto"}' } }] } }]) {
    const w = cliWorkspace(); const file = path.join(w.configDir, "config.json"); const before = fs.readFileSync(file, "utf8");
    try {
      const result = await voiceReadiness({ configDir: w.configDir, env: {}, preparar: true, fetchImpl: fakeFetch(options) });
      assert.equal(result.pronto, false);
      assert.equal(fs.readFileSync(file, "utf8"), before);
      assert.equal(JSON.stringify(result).includes("segredo"), false);
      assert.deepEqual(fs.readdirSync(w.dataDir), []);
    } finally { w.cleanup(); }
  }
});

test("diagnóstico distingue conexão, timeout, autenticação, HTTP e contrato sem expor detalhes", async () => {
  for (const [options, category] of [
    [{ failure: "TypeError" }, "conexao"], [{ failure: "TimeoutError" }, "timeout"],
    [{ status: 401 }, "autenticacao_401"], [{ status: 404 }, "http_404"],
    [{ content: { choices: [{ message: { content: "resposta privada fora do JSON" } }] } }, "contrato_invalido"],
  ] as const) {
    const w = cliWorkspace();
    fs.writeFileSync(path.join(w.configDir, "config.json"), JSON.stringify({ llm: configured }));
    try {
      const result = await voiceReadiness({ configDir: w.configDir, env: {}, fetchImpl: fakeFetch(options) });
      assert.equal(result.pronto, false);
      assert.equal(result.categoria, category);
      assert.equal(JSON.stringify(result).includes("segredo"), false);
      assert.equal(JSON.stringify(result).includes("resposta privada"), false);
    } finally { w.cleanup(); }
  }
});

test("falha de conexão preserva apenas o código técnico seguro da causa", async () => {
  const cause = Object.assign(new Error("mensagem privada sintética"), { code: "ECONNRESET" });
  const provider = new OpenAiCompatibleProvider({
    baseUrl: configured.baseUrl,
    model,
    timeoutMs: 1000,
    apiKey: null,
    fetchImpl: (async () => { throw new TypeError("fetch failed", { cause }); }) as typeof fetch,
  });
  await assert.rejects(
    provider.complete({ messages: [], tools: [], responseFormat: "json" }),
    (error: unknown) => error instanceof LlmProviderError
      && error.category === "conexao"
      && error.transportCode === "ECONNRESET"
      && !error.message.includes("mensagem privada sintética"),
  );
});

test("o log do usuário recebe capacidades e explicação; falha temporária preserva contexto e recupera", async () => {
  const w = cliWorkspace();
  const base = { context: { dataDir: w.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date() }, domain: "pessoal" as const, google: { clientId: null, clientSecret: null, calendarios: {} }, provider: null };
  try {
    const capabilities = await executeDialogueTurn({ ...base, state: emptyDialogue(), text: "O que que você faz?" });
    assert.match(capabilities.speak!, /Converso sobre assuntos gerais/);
    assert.equal(capabilities.conversa, "aberta");
    const help = await executeDialogueTurn({ ...base, state: capabilities.dialogo, text: "O que seria o modelo de linguagem está indisponível?" });
    assert.match(help.speak!, /parte que interpreta e responde/);
    assert.equal(help.conversa, "aberta");
    const lost = await executeDialogueTurn({ ...base, provider: new OpenAiCompatibleProvider({ baseUrl: configured.baseUrl, model, timeoutMs: 1000, apiKey: null, fetchImpl: fakeFetch({ failure: "TypeError" }) }), state: help.dialogo, text: "Quero conversar sobre minha rotina." });
    assert.equal(lost.conversa, "aberta");
    assert.equal(lost.dialogo.falhaModelo, "conexao");
    let observed = "";
    const provider = { id: "openai-compatible" as const, model, async complete(request: import("../src/domain/llm.js").LlmCompletionRequest) {
    if (request.responseSchema?.name === "moah_intent") return { provider: "openai-compatible" as const, model: "fixture", content: JSON.stringify({ intencao: intents.general }), toolCalls: [] };
      observed = JSON.stringify(request.messages);
      return { provider: "openai-compatible" as const, model, content: '{"kind":"clarify","text":"Qual parte da sua rotina você quer organizar?"}', toolCalls: [] };
    } };
    const recovered = await executeDialogueTurn({ ...base, provider, state: lost.dialogo, text: "Vamos tentar de novo." });
    assert.match(recovered.speak!, /Qual parte da sua rotina/);
    assert.match(observed, /Quero conversar sobre minha rotina/);
    assert.equal(recovered.tool, null);
    assert.equal(recovered.dialogo.falhaModelo, null);
  } finally { w.cleanup(); }
});

test("erros de transporte na leitura do corpo e resposta inválida têm causas seguras distintas", async () => {
  for (const [code, category] of [["ECONNREFUSED", "conexao"], ["UND_ERR_SOCKET", "conexao"], ["UND_ERR_BODY_TIMEOUT", "timeout"]] as const) {
    const fetchImpl = async () => new Response(new ReadableStream({
      start(controller) { controller.error(new TypeError("privado", { cause: { code } })); },
    }));
    const provider = new OpenAiCompatibleProvider({ ...configured, apiKey: null, fetchImpl });
    await assert.rejects(provider.complete({ messages: [], tools: [] }), (e: unknown) =>
      e instanceof LlmProviderError && e.category === category && e.transportCode === code && !e.message.includes("privado"));
  }
  const broken = new OpenAiCompatibleProvider({ ...configured, apiKey: null, fetchImpl: async () => Response.json({ choices: [{ message: {} }] }) });
  await assert.rejects(broken.complete({ messages: [], tools: [] }), (e: unknown) =>
    e instanceof LlmProviderError && e.category === "resposta_invalida");
});
