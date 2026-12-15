/** End-to-end turns with isolated state, real policy and storage, and fake external services. */
import assert from "node:assert/strict";
import path from "node:path";
import { emptyDialogue, executeDialogueTurn, readDialogueFile, writeDialogueFile } from "../src/application/voice/voice-dialogue.js";
import { checks, intents, capabilities } from "../src/application/conversation/dialogue-intents.js";
import { analysisTasks, executeAnalysisTask } from "../src/infrastructure/review/analysis-tasks.js";
import { writeTokens, GOOGLE_CONNECT_SCOPES } from "../src/infrastructure/google/oauth.js";
import type { LlmProvider } from "../src/domain/llm.js";
import { cliWorkspace } from "./helpers.js";
import { syntheticExecutor, syntheticProbe } from "./voice-scenario-runner.js";

export async function runSessionScenario(real?: LlmProvider) {
  const workspace = cliWorkspace();
  const file = path.join(workspace.dataDir, "dialogue.json");
  const sent: Array<{ us: number }> = [];
  const calendarCalls: string[] = [];
  const tasks = analysisTasks(workspace.dataDir, 60_000, async () => process.pid);
  const review = { probe: syntheticProbe, executor: syntheticExecutor(sent) };
  const turns: Array<{ stage: string; ms: number }> = [];
  let step = 0;
  try {
    writeTokens(workspace.dataDir, "imex", { email: "test@example.com", scope: GOOGLE_CONNECT_SCOPES.join(" "), accessToken: "fixture-imex", refreshToken: "fixture", expiresAt: "2099-01-01T00:00:00Z" });
    async function turn(text: string, intent: string) {
      step++;
      const started = Date.now();
      const provider: LlmProvider = real ?? { id: "openai-compatible", model: "fixture", async complete(request) {
        const name = request.responseSchema?.name;
        const intencao = name === "moah_capability" ? capabilities.review : name === "moah_check" ? checks[0] : intent;
        return { provider: "openai-compatible", model: "fixture", content: JSON.stringify({ intencao }), toolCalls: [] };
      } };
      let stage = "local";
      const result = await executeDialogueTurn({
        domain: "pessoal", text, state: readDialogueFile(file), provider, review, tasks,
        context: { dataDir: workspace.dataDir, timeZone: "America/Sao_Paulo", now: () => new Date("2026-12-12T14:00:00Z") },
        agendaDomains: ["pessoal", "imex"],
        google: { clientId: "fixture", clientSecret: null, calendarios: { imex: "primary" } },
        onInterpretation: stages => { stage = stages.map(s => s.tipo === "ferramenta" ? s.acao : s.tipo).join(","); },
        fetchImpl: async (url, init) => {
          const day = new URL(String(url)).searchParams.get("timeMin")?.slice(0, 10);
          if (new Headers(init?.headers).get("authorization") !== "Bearer fixture-imex" || !day) throw new Error("Conta ou intervalo incorreto");
          calendarCalls.push(day);
          return Response.json({ items: [{ status: "confirmed", summary: "Evento sintético", start: { dateTime: day + "T12:00:00.000Z" } }] });
        },
      });
      turns.push({ stage, ms: Date.now() - started });
      writeDialogueFile(file, result.dialogo);
      assert.doesNotMatch(JSON.stringify(result.dialogo), /Evento sintético|Diagnóstico sintético|fixture-imex/);
      return result;
    }
    const capability = await turn("Você consegue fazer o code review de algumas US?", intents.ability);
    assert.equal(capability.dialogo.delegacaoAssunto?.objetivo, "review");
    assert.equal(capability.dialogo.tarefas?.length ?? 0, 0);
    const batch = await turn("A 29728 e a 32265.", intents.targets);
    assert.deepEqual(batch.dialogo.delegacaoPendente?.us, ["29728", "32265"]);
    assert.equal(batch.dialogo.tarefas?.length ?? 0, 0);
    const queued = await turn("Isso, pode fazer.", intents.yes);
    assert.equal(queued.dialogo.tarefas?.length, 2);
    assert.doesNotMatch(queued.speak ?? "", /concluíd|encaminhei|enviei/i);
    const today = await turn("Enquanto isso, quais reuniões tenho hoje na IMEX?", intents.agenda);
    assert.match(today.speak ?? "", /Evento sintético/);
    const tomorrow = await turn("E amanhã?", intents.agenda);
    assert.match(tomorrow.speak ?? "", /Evento sintético/);
    const denied = await turn("E na Aluai?", intents.agenda);
    assert.equal(denied.status, "unavailable");
    assert.equal(denied.dialogo.consulta?.contexto, "aluai");
    assert.equal(denied.dialogo.consulta?.acao, "agenda");
    assert.match(denied.dialogo.consulta?.valor ?? "", /^(amanh[aã]|2026-12-13)$/);
    assert.deepEqual(calendarCalls, ["2026-12-12", "2026-12-13"]);
    assert.equal(sent.length, 0);
    for (const task of queued.dialogo.tarefas!) await executeAnalysisTask(workspace.dataDir, task.id, review.probe, review.executor);
    const status = await turn("Como estão aqueles reviews?", intents.status);
    assert.match(status.speak ?? "", /Diagnóstico sintético/);
    assert.deepEqual(sent.map(x => x.us), [29728, 32265]);
    const end = await turn("Obrigado.", intents.end);
    assert.equal(end.conversa, "encerrada");
    assert.deepEqual(end.dialogo, emptyDialogue());
    return { ok: true, turns };
  } catch (error) {
    return { ok: false, step, turns, reason: error instanceof Error ? error.message : "failure" };
  } finally {
    workspace.cleanup();
  }
}
