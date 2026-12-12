/** Entity normalization only. No intent, permission or execution is inferred here. */
export interface WorkItemEntities {
  ids: string[];
  ambiguous: boolean;
}

export function workItemEntities(text: string): WorkItemEntities {
  const ids: string[] = [];
  let ambiguous = false;
  let rest = text.toLowerCase();
  rest = rest.replace(/[?&]workitem=([1-9]\d{0,8})\b|\/_workitems\/edit\/([1-9]\d{0,8})\b/g, (_match, query: string, path: string) => {
    ids.push(query ?? path);
    return " ";
  });
  // A label anchors a number. Only conventional 1-3 + 3 digit grouping joins.
  rest = rest.replace(/\b(?:us|ocorr[eê]ncia|card)\s*[-#]?\s*([1-9]\d*(?:[ .-]\d+)*)/g, (_match, raw: string) => {
    const chunks = raw.split(/[ .-]/);
    if (chunks.length === 1 && /^[1-9]\d{0,8}$/.test(raw)) ids.push(raw);
    else if (chunks.length <= 3 && /^[1-9]\d{0,2}$/.test(chunks[0] ?? "") && chunks.slice(1).every(chunk => /^\d{3}$/.test(chunk))) ids.push(chunks.join(""));
    else ambiguous = true;
    return " ";
  });
  // Naked IDs are useful in replies to a question. Do not merge separate numbers.
  const bare = [...rest.matchAll(/\b[1-9]\d{2,8}\b/g)].map(match => match[0]);
  ids.push(...bare);
  return { ids: [...new Set(ids)], ambiguous };
}
