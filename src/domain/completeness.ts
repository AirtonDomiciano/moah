/** Recognizes a read-only acceptance request; does not infer a missing work item. */
export type CompletenessIntent = { us: string | null } | null;

export function completenessIntent(text: string, previous: { assunto: string | null; us: string | null; pergunta: string | null }): CompletenessIntent {
  const norm = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\b(aprova|aprove|merge|mescla|complete|conclua|cherry[ -]?pick|publica|publique|altere|crie|mova)\b/.test(norm)) return null;
  const requested = /\b(analis[ae]|analise|verifi(?:ca|que)|conf(?:ere|ira))\b/.test(norm) && /\b(us|ocorrencia|card)\b/.test(norm) && /\b(completa|completo|completude|aceite|liberacao|pronta|pronto)\b/.test(norm);
  const again = previous.assunto === "aceite-us" && /^(?:moah[, ]+)?(?:analisa|analise|verifica|verifique)(?: ela)? novamente[.!? ]*$/.test(norm.trim());
  const answer = previous.assunto === "aceite-us" && previous.pergunta === "us" && /^(?:us\s*)?\d{1,9}[.!? ]*$/.test(norm.trim());
  if (!requested && !again && !answer) return null;
  const explicit = [...norm.matchAll(/\b(?:us|ocorrencia|card)\s*#?\s*([1-9]\d{0,8})\b|[?&]workitem=([1-9]\d{0,8})\b|\/_workitems\/edit\/([1-9]\d{0,8})\b/g)].map(m => m[1] ?? m[2] ?? m[3]!);
  if (answer) explicit.push(norm.match(/[1-9]\d{0,8}/)?.[0] ?? "");
  const ids = [...new Set(explicit.filter(Boolean))];
  if (ids.length > 1) return { us: null };
  if (ids.length === 1) return { us: ids[0]! };
  return { us: again ? previous.us : null };
}
