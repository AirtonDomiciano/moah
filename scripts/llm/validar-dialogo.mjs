// Opt-in real Qwen interpretation; all action ports remain synthetic.
import fs from 'node:fs';
import { runSessionScenario } from '../../dist/tests/voice-session-scenario.js';
import { voiceScenarios } from '../../dist/tests/fixtures/voice-conversations.js';
import { runScenario } from '../../dist/tests/voice-scenario-runner.js';
import { OpenAiCompatibleProvider } from '../../dist/src/infrastructure/llm/openai-compatible.js';
const provider = new OpenAiCompatibleProvider({ baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen3.5:9b', timeoutMs: 60000, apiKey: null });
const results = [];
for (const scenario of voiceScenarios) {
  const result = await runScenario(scenario, provider);
  results.push(result);
  console.log(JSON.stringify(result));
}
const session = await runSessionScenario(provider);
console.log(JSON.stringify({ session }));
const times = results.map(r => r.ms).sort((a,b) => a-b);
const summary = { model: provider.model, total: results.length, passed: results.filter(r => r.ok).length, successRate: results.filter(r => r.ok).length / results.length, medianMs: times[Math.floor(times.length / 2)], p95Ms: times[Math.ceil(times.length * .95)-1], maxMs: times.at(-1) };
console.log(JSON.stringify({ summary }));
if (process.env.MOAH_DIALOGUE_REPORT) fs.writeFileSync(process.env.MOAH_DIALOGUE_REPORT, JSON.stringify({ summary, session, results }, null, 2));
if (!session.ok || results.some(r => !r.ok)) process.exitCode = 1;
