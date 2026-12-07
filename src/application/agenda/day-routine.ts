/** Resumo falado do dia: agenda de hoje, pendências e último checkpoint do domínio da sessão. */

import type { Domain } from "../../domain/constants.js";
import type { GoogleConfig, YogurtConfig } from "../../infrastructure/config.js";
import { defaultYogurt } from "../../infrastructure/config.js";
import type { YogurtCall } from "../../infrastructure/yogurt/client.js";
import { answerYogurtQuestion } from "../yogurt/voice.js";
import type { LlmProvider } from "../../domain/llm.js";
import { answerAgendaQuestion } from "./agenda-voice.js";
import { findCheckpoint, type WorkLogContext } from "../memory/work-log.js";
import {
  handleVoiceRequest,
  isDayRoutineRequest,
  requestsOtherDomain,
  type RoutineSourceState,
  type VoiceRequestResult,
} from "../voice/voice-request.js";

export async function answerSpokenRequest(input: {
  context: WorkLogContext;
  domain: Domain;
  text: string;
  google: GoogleConfig;
  provider: LlmProvider | null;
  fetchImpl?: typeof fetch;
  yogurt?: YogurtConfig;
  yogurtReader?: YogurtCall;
}): Promise<VoiceRequestResult> {
  if (isDayRoutineRequest(input.text) && !requestsOtherDomain(input.text, input.domain)) {
    return answerDayRoutine(input);
  }
  const yogurt = await answerYogurtQuestion(
    {
      context: input.context,
      config: input.yogurt ?? defaultYogurt(),
      ...(input.yogurtReader ? { reader: input.yogurtReader } : {}),
    },
    input.domain,
    input.text,
  );
  if (yogurt) {
    return yogurt;
  }
  const agenda = await answerAgendaQuestion(input);
  return agenda ?? handleVoiceRequest(input.context, input.domain, input.text);
}

async function answerDayRoutine(input: {
  context: WorkLogContext;
  domain: Domain;
  google: GoogleConfig;
  fetchImpl?: typeof fetch;
}): Promise<VoiceRequestResult> {
  const agenda = await readAgenda(input);
  const pendencias = readPending(input.context, input.domain);
  const checkpoint = readCheckpoint(input.context, input.domain);
  const speak = [agenda.speak, pendencias.speak, checkpoint.speak].join(" ");
  const fontes = { agenda: agenda.fonte, pendencias: pendencias.fonte, checkpoint: checkpoint.fonte };
  const leituraFalhou = Object.values(fontes).every((fonte) => fonte === "indisponivel" || fonte === "falha");
  return {
    status: leituraFalhou ? "unavailable" : "ok",
    terminal: speak,
    speak,
    tool: null,
    fontes,
  };
}

async function readAgenda(input: {
  context: WorkLogContext;
  domain: Domain;
  google: GoogleConfig;
  fetchImpl?: typeof fetch;
}): Promise<{ fonte: RoutineSourceState; speak: string }> {
  try {
    const result = await answerAgendaQuestion({
      context: input.context,
      domain: input.domain,
      text: "quais são minhas reuniões hoje",
      google: input.google,
      provider: null,
      ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
    });
    if (!result?.speak || result.status === "denied") {
      return { fonte: "falha", speak: "A agenda ficou indisponível." };
    }
    if (result.status === "ok" && result.speak.includes("não há reuniões")) {
      return { fonte: "vazio", speak: result.speak };
    }
    if (result.status === "ok") {
      return { fonte: "ok", speak: result.speak };
    }
    return { fonte: "indisponivel", speak: `A agenda ficou indisponível. ${result.speak}` };
  } catch {
    return { fonte: "falha", speak: "A agenda ficou indisponível." };
  }
}

function readPending(context: WorkLogContext, domain: Domain): { fonte: RoutineSourceState; speak: string } {
  try {
    const result = handleVoiceRequest(context, domain, "Quais são as pendências?");
    if (result.status !== "ok" || !result.speak) {
      return { fonte: "falha", speak: "As pendências ficaram indisponíveis." };
    }
    if (result.speak === "Não há pendências.") {
      return { fonte: "vazio", speak: result.speak };
    }
    return { fonte: "ok", speak: result.speak };
  } catch {
    return { fonte: "falha", speak: "As pendências ficaram indisponíveis." };
  }
}

function readCheckpoint(context: WorkLogContext, domain: Domain): { fonte: RoutineSourceState; speak: string } {
  try {
    const result = handleVoiceRequest(context, domain, "Onde paramos?");
    if (result.status !== "ok" || !result.speak) {
      return { fonte: "falha", speak: "O checkpoint ficou indisponível." };
    }
    if (result.speak.startsWith("Nenhum checkpoint")) {
      return { fonte: "vazio", speak: "Não há checkpoint." };
    }
    const record = findCheckpoint(context, { domain, project: null });
    if (!record) {
      return { fonte: "vazio", speak: "Não há checkpoint." };
    }
    const where = record.project ? `No projeto ${record.project}` : "Checkpoint";
    return { fonte: "ok", speak: `${where}: ${result.speak}` };
  } catch {
    return { fonte: "falha", speak: "O checkpoint ficou indisponível." };
  }
}
