/** Semantic decisions become bounded, validated requests to the existing IMEX executor. */
import { randomUUID } from "node:crypto";
import { normalizeUtterance } from "../../domain/speech-text.js";
import { workItemEntities } from "../../domain/work-item-entities.js";
import type { AnalysisObjective, AnalysisTask } from "../../domain/dialogue-actions.js";
import { recordAgent } from "../../domain/observability.js";
import { delegateReview, preflight } from "./review-delegation.js";
import { finish, pushTurn, type VoiceDialogue } from "../conversation/dialogue-state.js";
import type { ConversationInterpretation } from "../conversation/dialogue-interpreter.js";
import type { executeDialogueTurn } from "../voice/voice-dialogue.js";

type Input = Parameters<typeof executeDialogueTurn>[0];
const labels: Record<AnalysisObjective, string> = { review: "code review", completude: "análise de completude", criterios: "análise dos critérios de aceite", tecnica: "análise técnica" };

export async function applyDelegation(input: Input, session: VoiceDialogue, text: string, interpretation: ConversationInterpretation) {
  const stage = interpretation.etapas[0];
  if (!stage || interpretation.etapas.length !== 1) return null;
  const result = (speak: string, decisao: string, status: "ok" | "unavailable" | "ambiguous" = "ok", tool: string | null = null, details?: string) => ({
    decisao, result: finish({ status, terminal: details ? `${speak}\n${details}` : speak, speak, tool }, pushTurn(session, text, null), "aberta", details ? `${speak}\nDetalhes verificados: ${details}` : undefined),
  });
  if (stage.tipo === "capacidades") {
    session.delegacaoPendente = null;
    session.delegacaoAssunto = null;
    session.us = null;
    if (!["review", "completude", "criterios", "tecnica", "imex"].includes(stage.acao)) return null;
    session.assunto = null;
    if (input.domain === "aluai") return result("Nesta sessão não tenho acesso ao executor da IMEX.", "capacidades", "unavailable");
    if (!input.review) return result("Posso encaminhar análises ao Cursor da IMEX, mas o executor não está configurado nesta chamada.", "capacidades", "unavailable");
    const blocker = await reviewAvailability(input.review);
    const ready = blocker === null;
    if (stage.acao === "imex") {
      return result(ready
        ? "Consigo solicitar análises de US ao Cursor da IMEX. O acesso a outras informações depende da autorização de cada fonte."
        : `Ainda não consigo encaminhar análises ao Cursor IMEX. ${blocker!.speak}`, "capacidades", ready ? "ok" : "unavailable", null, blocker?.details);
    }
    const objetivo = stage.acao as AnalysisObjective;
    session.delegacaoAssunto = { objetivo, solicitado: false };
    session.assunto = objetivo;
    return result(ready ? `Consigo encaminhar ${labels[objetivo]} ao Cursor da IMEX. Quais são os números das US?` : `Ainda não consigo encaminhar análises ao Cursor IMEX. ${blocker!.speak}`, "capacidades", ready ? "ok" : "unavailable", null, blocker?.details);
  }
  if (stage.tipo === "recusar") {
    session.delegacaoPendente = null; session.delegacaoAssunto = null; session.proposta = null; session.propostaGeral = null;
    return result("Tudo bem. Descartei a proposta.", "recusar");
  }
  if (stage.tipo === "tarefas") {
    session.delegacaoPendente = null;
    const tasks = await Promise.all((session.tarefas ?? []).map(async ref => {
      const task = await input.tasks?.read(ref.id).catch(() => null);
      if (!task || task.id !== ref.id || task.us !== ref.us || task.objetivo !== ref.objetivo) return "Não consegui consultar o estado dessa análise.";
      return taskSpeech(task);
    }));
    const speak = tasks.length ? tasks.join(" ") : "Não há análises acompanhadas nesta sessão.";
    return { decisao: "tarefas", result: finish({ status: "ok", terminal: speak, speak, tool: null }, pushTurn(session, text, null), "aberta", "Estado das análises consultado.") };
  }
  if (stage.tipo !== "delegar" && stage.tipo !== "confirmar") {
    session.delegacaoPendente = null;
    session.delegacaoAssunto = null;
    return null;
  }
  if (input.domain === "aluai" || normalizeUtterance(text).split(" ").includes("aluai")) {
    session.delegacaoPendente = null;
    session.delegacaoAssunto = null;
    return result("O executor de análises disponível atende apenas à IMEX.", "indisponivel", "unavailable");
  }
  const entities = workItemEntities(text);
  const pending = session.delegacaoPendente;
  session.delegacaoPendente = null;
  session.esclarecimento = null;
  const sameIds = (ids: string[]) => ids.length === entities.ids.length && ids.every(id => entities.ids.includes(id));
  if (entities.ambiguous || entities.ids.length > 10 || text.length > 2000) {
    return result("Não tenho certeza dos números. Pode dizer até dez US completas?", "esclarecer", "ambiguous");
  }
  if (pending && (pending.expiresAt <= input.context.now().getTime() || pending.escopo !== "analise" || pending.dominio !== "imex")) {
    return result("A proposta expirou. Qual análise você quer solicitar?", "esclarecer", "ambiguous");
  }
  if (stage.tipo === "confirmar") {
    if (!pending || pending.id !== stage.propostaId || (entities.ids.length && !sameIds(pending.us))) {
      return result("Não há uma proposta válida para esse pedido. Qual análise você quer solicitar?", "esclarecer", "ambiguous");
    }
    return { decisao: "delegar", result: await dispatchAnalyses(input, pushTurn(session, text, null), pending.us, pending.objetivo, pending.repetir) };
  }
  const { objetivo, us: ids, modo } = stage;
  const subject = session.delegacaoAssunto;
  const repeat = modo === "repetir";
  const prior = !entities.ids.length && repeat && subject?.objetivo === objetivo && ids.length === 1 && session.us === ids[0];
  if (!sameIds(ids) && !prior) {
    return result("Não tenho certeza do número da US. Pode dizer o número completo?", "esclarecer", "ambiguous");
  }
  session.delegacaoAssunto = { objetivo, solicitado: modo === "solicitar" && subject?.solicitado !== false };
  session.assunto = objetivo === "completude" ? "aceite-us" : objetivo;
  if (!ids.length) return result(`Quais são os números das US para ${labels[objetivo]}?`, "esclarecer", "ambiguous");
  // Only the confirm transition consumes a proposal. New targets require a new approval.
  if (modo !== "solicitar" || subject?.solicitado === false || pending || text.trim().endsWith("?")) {
    session.delegacaoPendente = { id: `prop_${randomUUID()}`, objetivo, us: ids, dominio: "imex", escopo: "analise", expiresAt: input.context.now().getTime() + 5 * 60_000, repetir: repeat };
    return result(`Você quer que eu encaminhe ${labels[objetivo]} das US ${ids.join(" e ")} ao Cursor da IMEX, somente para análise?`, "autorizar");
  }
  return { decisao: "delegar", result: await dispatchAnalyses(input, pushTurn(session, text, null), ids, objetivo, false) };
}

/** Shared dispatch for explicit offline requests and semantic plans. No transcript crosses the port. */
export async function dispatchAnalyses(input: Input, session: VoiceDialogue, ids: string[], objetivo: AnalysisObjective, repeat: boolean) {
  if (input.domain === "aluai" || normalizeUtterance(input.text).split(" ").includes("aluai")) {
    const speak = "O executor de análises disponível atende apenas à IMEX.";
    return finish({ status: "denied", terminal: speak, speak, tool: null }, session, "aberta");
  }
  if (!ids.length || ids.length > 10 || new Set(ids).size !== ids.length || ids.some(id => !/^[1-9]\d{0,8}$/.test(id))) {
    const speak = "Pode confirmar os números completos das US?";
    return finish({ status: "ambiguous", terminal: speak, speak, tool: null }, session, "aberta");
  }
  session.us = ids.length === 1 ? ids[0]! : null;
  session.delegacaoAssunto = { objetivo, solicitado: true };
  const speeches: string[] = [];
  const diagnostics: string[] = [];
  const evidence: string[] = [];
  let unavailable = false;
  for (const us of ids) {
    const key = `${objetivo}:${us}`;
    if (session.acoes.includes(key) && !repeat) {
      recordAgent({ status: "duplicate", durationMs: 0, executionId: null, attempts: 0, sent: false });
      speeches.push(`Já registrei um pedido para a US ${us} nesta conversa. Posso consultar o estado.`);
      continue;
    }
    if (!input.review) {
      speeches.push("O executor da IMEX está indisponível. Nenhuma análise foi enviada.");
      unavailable = true;
      continue;
    }
    if (input.tasks) {
      // Check before creating a persistent task. The worker must still check
      // again: availability can change after this probe or during a batch.
      const blocker = await reviewAvailability(input.review);
      if (blocker !== null) {
        speeches.push(`A análise da US ${us} não foi enviada ao Cursor. ${blocker.speak}`);
        diagnostics.push(`US ${us}: ${blocker.details}`);
        unavailable = true;
        continue;
      }
      const task = await input.tasks.start(us, objetivo);
      session.tarefas = [...(session.tarefas ?? []), { id: task.id, us, objetivo }].slice(-40);
      if (task.estado !== "falha" || task.enviado) session.acoes.push(key);
      unavailable ||= task.estado === "falha" || task.estado === "interrompido";
      speeches.push(taskSpeech(task));
      continue;
    }
    const report = await delegateReview({ us: Number(us), ...(objetivo === "review" ? {} : { objetivo }), execucao: null, signal: new AbortController().signal, probe: input.review.probe, executor: input.review.executor });
    if (report.enviado) session.acoes.push(key);
    unavailable ||= report.status !== "concluido";
    if (report.status === "concluido") {
      const intro = objetivo === "review" ? `Review da US ${us} concluído.` : `${labels[objetivo]} da US ${us}.`;
      speeches.push(`${intro} ${report.resumo.slice(0, 400)}`);
      evidence.push(...report.evidencias);
    } else {
      speeches.push(report.enviado ? `Não consegui confirmar o resultado da US ${us}. Não repeti o pedido.` : `A análise da US ${us} não foi enviada.`);
    }
  }
  const speak = speeches.join(" ");
  const tool = objetivo === "review" ? "review_us" : `analisar_${objetivo}_us`;
  return finish({ status: unavailable ? "unavailable" : "ok", terminal: [speak, ...diagnostics, ...evidence].join("\n"), speak, tool }, session, "aberta", diagnostics.length ? `${speak}\nDetalhes verificados: ${diagnostics.join(" ")}` : "Pedido de análise tratado. Consulte as tarefas para obter o estado.");
}

/** Only preflight's fixed messages cross to speech; probe exceptions stay private. */
async function reviewAvailability(review: NonNullable<Input["review"]>): Promise<{ speak: string; details: string } | null> {
  try {
    const blockers = preflight(await review.probe.inspect());
    return blockers.length ? { speak: "A integração precisa de ajustes.", details: blockers.map(item => item.evidence).join(" ") } : null;
  } catch {
    const speak = "Não consegui verificar a disponibilidade do Cursor da IMEX.";
    return { speak, details: speak };
  }
}

function taskSpeech(task: AnalysisTask): string {
  if (task.estado === "concluido") {
    const report = task.report;
    if (!report || !task.enviado || report.status !== "concluido" || report.execucao !== task.id || String(report.us) !== task.us || report.dominio !== "imex" || report.escopo !== "analise") return "Não consegui validar o resultado dessa análise.";
    return `US ${task.us}. ${report.resumo.slice(0, 400)}`;
  }
  if (task.estado === "falha") {
    if (task.enviado) return `US ${task.us}. Não consegui confirmar o resultado.`;
    const reason = task.report?.status === "autenticacao" ? " Não foi possível confirmar a autenticação do Cursor Agent."
      : task.report?.status === "indisponivel" ? " A integração do Cursor está indisponível." : "";
    return `US ${task.us}. A análise não foi enviada ao Cursor.${reason}`;
  }
  if (task.estado === "interrompido") return `O acompanhamento da US ${task.us} foi interrompido. Não reenviei a execução.`;
  return task.enviado
    ? `A análise da US ${task.us} foi enviada ao Cursor. Ainda estou aguardando o resultado.`
    : `A análise da US ${task.us} entrou na fila local. O envio ao Cursor ainda não foi confirmado.`;
}
