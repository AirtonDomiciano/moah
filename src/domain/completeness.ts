import { workItemEntities } from "./work-item-entities.js";

/** Recognizes a read-only acceptance request; does not infer a missing work item. */
export type CompletenessIntent = { us: string | null } | null;

export function completenessIntent(text: string, previous: { assunto: string | null; us: string | null; pergunta: string | null }): CompletenessIntent {
  const norm = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\b(nao|aprova|aprove|merge|mescla|complete|conclua|cherry[ -]?pick|publica|publique|altere|crie|mova)\b/.test(norm)) return null;
  const requested = /\b(analis[ae]|analise|verifi(?:ca|que)|conf(?:ere|ira))\b/.test(norm) && /\b(us|ocorrencia|card)(?=\b|\d)/.test(norm) && /\b(completas?|completos?|completude|liberacao|prontas?|prontos?)\b/.test(norm);
  const again = previous.assunto === "aceite-us" && /^(?:moah[, ]+)?(?:analisa|analise|verifica|verifique)(?: ela)? novamente[.!? ]*$/.test(norm.trim());
  const answer = previous.assunto === "aceite-us" && previous.pergunta === "us" && /^(?:us\s*)?\d{1,9}[.!? ]*$/.test(norm.trim());
  if (!requested && !again && !answer) return null;
  const labeled = /\b(?:us|ocorrencia|card)\s*[-#]?\s*\d|[?&]workitem=|\/_workitems\/edit\//.test(norm);
  const { ids, ambiguous } = workItemEntities(norm);
  if (ambiguous || ids.length > 1) return { us: null };
  if (answer || labeled) return { us: ids[0] ?? null };
  return { us: again ? previous.us : null };
}
