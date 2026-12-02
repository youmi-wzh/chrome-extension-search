import { MAX_MATCHES, searchSchema, type SearchRequest, type SearchResult } from './protocol';

/** This function must only run in a terminable Worker for untrusted regexes. */
export function matchText(input: SearchRequest): SearchResult {
  const request = searchSchema.parse(input);
  const result: SearchResult = { type: 'result', id: request.id, matches: [], limited: false, zeroLength: false };
  const { query, regex, caseSensitive } = request.options;
  if (!query) return result;
  const source = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let pattern: RegExp;
  try { pattern = new RegExp(source, caseSensitive ? 'gu' : 'giu'); }
  catch { return { ...result, error: 'syntax' }; }
  for (const match of request.text.matchAll(pattern)) {
    if (match[0].length === 0) { result.zeroLength = true; continue; }
    if (result.matches.length === MAX_MATCHES) { result.limited = true; break; }
    result.matches.push([match.index, match.index + match[0].length]);
  }
  return result;
}
