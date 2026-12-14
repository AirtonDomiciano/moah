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
  // A second unlabelled number needs an explicit list boundary. Never treat
  // a PR, a date or part of a split number as another target by accident.
  for (const match of rest.matchAll(/\b[1-9]\d{2,8}\b/g)) {
    const prefix = rest.slice(0, match.index);
    const suffix = rest.slice(match.index! + match[0].length);
    const delimiter = /(?:\be|[,;])\s*(?:a\s+)?$/.test(prefix);
    if ((ids.length && !delimiter) || /\d[.\/-]$|\b(?:pr|build|ano)\s*#?\s*$/.test(prefix) || /^[.\/-]\d/.test(suffix)) {
      ambiguous = true;
    } else {
      ids.push(match[0]);
    }
  }
  return { ids: [...new Set(ids)], ambiguous };
}
