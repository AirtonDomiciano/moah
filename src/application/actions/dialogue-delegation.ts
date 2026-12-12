/** Semantic decisions become bounded, validated requests to the existing IMEX executor. */
import { randomUUID } from "node:crypto";
import { workItemEntities } from "../../domain/work-item-entities.js";
import type { AnalysisObjective, AnalysisTask } from "../../domain/dialogue-actions.js";
import { delegateReview, preflight } from "./review-delegation.js";
import { finish, pushTurn, type VoiceDialogue } from "../conversation/dialogue-state.js";
import type { ConversationInterpretation } from "../conversation/dialogue-interpreter.js";
import type { executeDialogueTurn } from "../voice/voice-dialogue.js";

type Input = Parameters<typeof executeDialogueTurn>[0];
const labels: Record<AnalysisObjective, string> = { review: "code review", completude: "análise de completude", criterios: "análise dos critérios de aceite", tecnica: "análise técnica" };

export async function applyDelegation(input: Input, session: VoiceDialogue, text: string, interpretation: ConversationInterpretation) {
  const stage = interpretation.etapas[0];
  if (!stage || interpretation.etapas.length !== 1) return null;
  const result = (speak: string, decisao: string, status: "ok" | "unavailable" | "ambiguous" = "ok", tool: string | null = null) => ({
    decisao, result: finish({ status, terminal: speak, speak, tool }, pushTurn(session, text, null), "aberta"),
  });
  if (stage.tipo === "capacidades") {
    session.delegacaoPendente = null;
    if (!["review", "completude", "criterios", "tecnica", "imex"].includes(stage.acao)) return null;
    const objetivo = stage.acao === "imex" ? "review" : stage.acao as AnalysisObjective;
    session.delegacaoAssunto = { objetivo, solicitado: false };
    session.assunto = objetivo;
    if (!input.review) return result("Posso encaminhar análises ao Cursor da IMEX, mas o executor não está configurado nesta chamada.", "capacidades", "unavailable");
    let ready = false;
    try { ready = preflight(await input.review.probe.inspect()).length === 0; } catch { /* No claim of availability without evidence. */ }
    return result(ready ? `Consigo encaminhar ${labels[objetivo]} ao Cursor da IMEX. Quais são os números das US?` : "Tenho a integração de análise com o Cursor da IMEX, mas ela não está pronta para receber pedidos agora. Podemos preparar os números das US.", "capacidades", ready ? "ok" : "unavailable");
  }
  if (stage.tipo === "recusar") {
    session.delegacaoPendente = null; session.delegacaoAssunto = null; session.proposta = null; session.propostaGeral = null;
    return result("Tudo bem. Descartei a proposta.", "recusar");
  }
  if (stage.tipo === "tarefas") {
    const tasks = await Promise.all((session.tarefas ?? []).map(async task => input.tasks ? await input.tasks.read(task.id) : null));
    return result(tasks.length ? tasks.map(task => task ? taskSpeech(task) : "Não consegui consultar o estado dessa análise.").join(" ") : "Não há análises acompanhadas nesta sessão.", "tarefas");
  }
  if (stage.tipo !== "delegar" && stage.tipo !== "confirmar") {
    // A new topic cannot silently authorize the previous proposal later.
    if (stage.tipo !== "esclarecer") { session.delegacaoPendente = null; session.delegacaoAssunto = null; }
    return null;
  }
  let objetivo: AnalysisObjective;
  let ids: string[];
  let repeat = false;
  if (stage.tipo === "confirmar") {
    const pending = session.delegacaoPendente;
    if (!pending || pending.id !== stage.propostaId || pending.expiresAt < input.context.now().getTime()) {
      session.delegacaoPendente = null;
      return result("Não há uma proposta válida para confirmar. Qual análise você quer solicitar?", "esclarecer", "ambiguous");
    }
    const mentioned = workItemEntities(text);
    if (mentioned.ambiguous || mentioned.ids.some(id => !pending.us.includes(id))) return result("O número mudou. Confirme a análise e as US antes de eu encaminhar.", "esclarecer", "ambiguous");
    objetivo = pending.objetivo; ids = pending.us; repeat = pending.repetir;
    session.delegacaoPendente = null; // Consume before dispatch, including failures.
  } else {
    objetivo = stage.objetivo; ids = stage.us; repeat = stage.modo === "repetir";
    const entities = workItemEntities(text);
    const previous = session.delegacaoPendente?.us ?? (session.us && session.delegacaoAssunto?.objetivo === objetivo ? [session.us] : []);
    if (entities.ambiguous || ids.some(id => !entities.ids.includes(id) && !previous.includes(id))) {
      return result("Não tenho certeza do número da US. Pode dizer o número completo?", "esclarecer", "ambiguous");
    }
    const subject = session.delegacaoAssunto;
    session.delegacaoAssunto = { objetivo, solicitado: stage.modo === "solicitar" && subject?.solicitado !== false };
    session.assunto = objetivo === "completude" ? "aceite-us" : objetivo;
    if (!ids.length) return result(`Quais são os números das US para ${labels[objetivo]}?`, "esclarecer", "ambiguous");
    // Correcting a proposal changes its fingerprint and needs a new approval.
    const pending = session.delegacaoPendente;
    const changed = pending && (pending.objetivo !== objetivo || pending.us.join(",") !== ids.join(","));
    const confirmingExisting = pending && !changed && stage.modo === "solicitar";
    if (stage.modo === "propor" || stage.modo === "corrigir" || (subject?.solicitado === false && !confirmingExisting) || changed) {
      session.delegacaoPendente = { id: `prop_${randomUUID()}`, objetivo, us: ids, dominio: "imex", escopo: "analise", expiresAt: input.context.now().getTime() + 5 * 60_000, repetir: repeat };
      return result(`Você quer que eu encaminhe ${labels[objetivo]} das US ${ids.join(" e ")} ao Cursor da IMEX, somente para análise?`, "autorizar");
    }
    if (pending && pending.expiresAt < input.context.now().getTime()) {
      session.delegacaoPendente = null;
      return result("A proposta expirou. Qual análise você quer solicitar?", "esclarecer", "ambiguous");
    }
    session.delegacaoPendente = null;
  }
  session.us = ids.length === 1 ? ids[0]! : null;
  session.delegacaoAssunto = { objetivo, solicitado: true };
  const speeches: string[] = [];
  let unavailable = false;
  for (const us of ids) {
    const key = `${objetivo}:${us}`;
    if (session.acoes.includes(key) && !repeat) { speeches.push(`A análise da US ${us} já foi solicitada nesta conversa. Posso consultar o estado.`); continue; }
    if (!input.review) { speeches.push("O executor da IMEX não está disponível; nenhuma análise foi enviada."); unavailable = true; continue; }
    if (input.tasks) {
      const task = await input.tasks.start(us, objetivo);
      session.tarefas = [...(session.tarefas ?? []), { id: task.id, us, objetivo }].slice(-40);
      session.acoes.push(key);
      speeches.push(taskSpeech(task));
    } else {
      const report = await delegateReview({ us: Number(us), ...(objetivo === "review" ? {} : { objetivo }), execucao: null, signal: new AbortController().signal, probe: input.review.probe, executor: input.review.executor });
      if (report.enviado) session.acoes.push(key);
      unavailable ||= report.status !== "concluido";
      speeches.push(report.status === "concluido" ? `${labels[objetivo]} da US ${us}: ${report.resumo}` : report.erro ?? "Não consegui concluir a análise.");
    }
  }
  const outcome = result(speeches.join(" "), "delegar", unavailable ? "unavailable" : "ok", objetivo === "review" ? "review_us" : `analisar_${objetivo}_us`);
  // The corporate answer is presented once, but never becomes personal conversation memory.
  outcome.result.dialogo.turns = outcome.result.dialogo.turns.map(turn => turn.papel === "moah" && turn.texto === outcome.result.speak ? { ...turn, texto: "Resultado de análise apresentado. Consulte tarefas para obter o estado atual." } : turn);
  outcome.result.dialogo.ultimoResultado = { ferramenta: outcome.result.tool, status: outcome.result.status, resumo: "Resultado de análise apresentado." };
  return outcome;
}

function taskSpeech(task: AnalysisTask): string {
  if (task.estado === "concluido" && task.report) return `US ${task.us}: ${task.report.resumo}`;
  if (task.estado === "falha") return `US ${task.us}: ${task.enviado ? "a análise falhou após o envio" : "não foi enviada ao Cursor"}.`;
  if (task.estado === "interrompido") return `O acompanhamento da US ${task.us} foi interrompido. Não reenviei a execução.`;
  return `A análise da US ${task.us} entrou na fila local. Ainda estou aguardando o resultado do Cursor.`;
}
