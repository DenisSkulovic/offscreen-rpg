import { extractLines } from '../grep/lines.rules.js';
import type { InvalidQuery, SearchMode } from './search.types.js';

export const MAX_QUERY_LENGTH = 1000;

const words = (text: string): string[] => text.match(/[\p{L}\p{N}_]+/gu) ?? [];

/** The end of the token or quoted phrase at `index`, and the words it contributes. */
function readToken(
  query: string,
  index: number,
): { readonly end: number; readonly terms: string[] } {
  if (query[index] === '"') {
    const close = query.indexOf('"', index + 1);
    const end = close === -1 ? query.length : close;
    return { end: end + 1, terms: words(query.slice(index + 1, end)) };
  }
  let end = index;
  while (end < query.length && !/\s/u.test(query.charAt(end))) {
    end += 1;
  }
  const token = query.slice(index, end);
  return { end, terms: token.toLowerCase() === 'or' ? [] : words(token) };
}

/**
 * Positive terms of a `websearch_to_tsquery` string, in order, for line localization
 * only (PostgreSQL alone interprets the query). A term preceded by `-` at a token start
 * is negated and ignored, `or` is an operator, text inside double quotes counts as
 * positive words (a quoted phrase negated by a leading `-` is ignored whole). An
 * unbalanced quote runs to the end.
 */
export function positiveTerms(query: string): string[] {
  const terms: string[] = [];
  let index = 0;
  while (index < query.length) {
    if (/\s/u.test(query.charAt(index))) {
      index += 1;
      continue;
    }
    const negated = query[index] === '-';
    const token = readToken(query, negated ? index + 1 : index);
    if (!negated) {
      terms.push(...token.terms);
    }
    index = token.end;
  }
  return terms;
}

/** Validates a content/metadata query before any SQL. */
export function validateQuery(
  query: string,
  mode: SearchMode,
): InvalidQuery | undefined {
  if (typeof query !== 'string' || query.trim() === '') {
    return { kind: 'invalid-query', reason: 'empty' };
  }
  if (query.length > MAX_QUERY_LENGTH) {
    return { kind: 'invalid-query', reason: 'too-long' };
  }
  if (query.includes('\0') || !query.isWellFormed()) {
    return { kind: 'invalid-query', reason: 'nul' };
  }
  if (mode === 'content' && positiveTerms(query).length === 0) {
    return { kind: 'invalid-query', reason: 'no-positive-terms' };
  }
  return undefined;
}

/** `LIKE` pattern matching `needle` as a case-sensitive substring (escape char `\`). */
export function likeContains(needle: string): string {
  return `%${needle.replace(/[\\%_]/g, '\\$&')}%`;
}

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Line of the first positive term inside the best chunk, document-relative; else null. */
export function localizeLine(
  query: string,
  chunkText: string | null,
  linesBefore: number,
): number | null {
  const [term] = positiveTerms(query);
  if (term === undefined || chunkText === null) {
    return null;
  }
  const found = extractLines(chunkText, new RegExp(escapeRegExp(term), 'i'), {
    maxCountPerFile: 1,
  }).matches[0];
  return found === undefined ? null : linesBefore + found.line;
}
