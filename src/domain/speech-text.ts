/** Fatos do texto falado. Não decide ação nem chama modelo. */

export const INTERPRETATION_TASK = "Tarefa: interpretar fala transcrita.";

const CLOSED = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "a",
  "o",
  "os",
  "as",
  "um",
  "uma",
  "na",
  "no",
  "nas",
  "nos",
  "pra",
  "para",
  "pro",
  "por",
  "favor",
  "me",
  "com",
  "em",
  "e",
  "agora",
  "ai",
  "entao",
  "depois",
  "us",
  "numero",
  "n",
  "outra",
  "outro",
  "essa",
  "esse",
  "desta",
  "deste",
  "daquela",
  "daquele",
  "dela",
  "dele",
  "mesmo",
  "mesma",
  "porfavor",
  "pfv",
  "code",
  "review",
]);

const VERBS = new Set([
  "faz",
  "fazer",
  "faca",
  "quero",
  "pede",
  "peca",
  "pode",
  "manda",
  "solicita",
  "solicitar",
  "preciso",
  "precisa",
  "analisa",
  "analisar",
  "olha",
  "veja",
  "ver",
  "confere",
  "conferir",
  "revisa",
  "revisar",
  "revise",
  "reveja",
  "revisao",
]);

const REVIEW_TARGETS = ["review", "revisa", "revisar", "revise", "revisao", "reveja"];

export function normalizeUtterance(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[?!.,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripWake(norm: string): string {
  return norm.replace(/^(?:moah|moa)(?:\s+|$)/, "").trim();
}

export function extractWorkItemIds(norm: string): string[] {
  const labeled = [...norm.matchAll(/\bus\s*([1-9]\d{2,8})\b/g)].map((match) => match[1] ?? "");
  const found = labeled.filter(Boolean);
  if (found.length > 0) {
    return unique(found);
  }
  const bare = [...norm.matchAll(/\b([1-9]\d{2,8})\b/g)].map((match) => match[1] ?? "").filter(Boolean);
  return unique(bare);
}

export function mentionsReview(norm: string): boolean {
  return /\bcode review\b/.test(norm) || /\breview\b/.test(norm) || /\brevis(?:a|ar|e|ao)\b/.test(norm) || /\breveja\b/.test(norm);
}

export function looksLikeReviewToken(token: string): boolean {
  if (token.length < 4) {
    return false;
  }
  return REVIEW_TARGETS.some((target) => {
    if (token === target) {
      return true;
    }
    const limit = target.length >= 6 ? 2 : 1;
    return levenshtein(token, target) <= limit;
  });
}

export function mayNeedInterpretation(norm: string): boolean {
  if (extractWorkItemIds(norm).length > 0) {
    return true;
  }
  return norm.split(" ").some((token) => looksLikeReviewToken(token) || token === "review");
}

/** Pedido de review explícito, sem palavra fora do vocabulário conhecido. */
export function isExplicitReviewRequest(norm: string): boolean {
  if (!mentionsReview(norm)) {
    return false;
  }
  const ids = extractWorkItemIds(norm);
  const tokens = norm.split(" ").filter(Boolean);
  if (tokens.some((token) => !isKnownToken(token, ids))) {
    return false;
  }
  if (ids.length >= 1) {
    return true;
  }
  return tokens.some((token) => VERBS.has(token)) || /\bcode review\b/.test(norm) || /\breview\b/.test(norm);
}

export function hasUnknownToken(norm: string): boolean {
  const ids = extractWorkItemIds(norm);
  return norm.split(" ").some((token) => token.length > 0 && !isKnownToken(token, ids) && !isReplyWord(token));
}

export function pointsAtContext(norm: string): boolean {
  return /\b(dela|dele|dessa|desse|nela|nele|mesma|mesmo|essa|esse)\b/.test(norm);
}

export function isConfirmUtterance(norm: string): boolean {
  return /^(sim|isso|isso mesmo|isso ai|pode|pode fazer|pode sim|sim pode|sim pode fazer|pode fazer sim|quero|quero sim|confirma|confirmo|manda ver|faz isso|pode mandar)$/.test(
    norm,
  );
}

export function isRefusalUtterance(norm: string): boolean {
  return /^(nao|nao quero|nao precisa|nao quero nao|nao obrigado|nao obrigada|deixa|deixa pra la|deixa quieto|cancela|melhor nao|nao era isso)$/.test(
    norm,
  );
}

export function isAmbiguousUtterance(norm: string): boolean {
  return /^(talvez|nao sei|sei la|hm+|ahn+|pode ser|acho que sim|acho que nao|tanto faz|depois|olha|como assim|repete|que)$/.test(
    norm,
  );
}

function isKnownToken(token: string, ids: string[]): boolean {
  if (CLOSED.has(token) || VERBS.has(token) || isReplyWord(token)) {
    return true;
  }
  if (ids.includes(token)) {
    return true;
  }
  return /^us[1-9]\d{2,8}$/.test(token) && ids.includes(token.slice(2));
}

function isReplyWord(token: string): boolean {
  return (
    token === "nao" ||
    token === "sim" ||
    token === "isso" ||
    token === "mesmo" ||
    token === "confirma" ||
    token === "confirmo" ||
    token === "corrige" ||
    token === "corrigir" ||
    token === "troca" ||
    token === "trocar" ||
    token === "verdade" ||
    token === "quis" ||
    token === "dizer" ||
    token === "queria" ||
    token === "era" ||
    token === "obrigado" ||
    token === "obrigada" ||
    token === "valeu"
  );
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function levenshtein(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  if (left.length === 0) {
    return right.length;
  }
  if (right.length === 0) {
    return left.length;
  }
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    let previous = i - 1;
    row[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const current = row[j] ?? 0;
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      row[j] = Math.min(current + 1, (row[j - 1] ?? 0) + 1, previous + cost);
      previous = current;
    }
  }
  return row[right.length] ?? 0;
}
