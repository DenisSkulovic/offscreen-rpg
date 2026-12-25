import { extractLines } from '../../lines/lines.rules.js';
import type {
  InvalidQuery,
  RankedWorkingBody,
  SearchMode,
} from './search.types.js';

export const MAX_QUERY_LENGTH = 1000;
const EXCERPT_UNITS = 200;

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
    return { kind: 'invalid_query', reason: 'empty' };
  }
  if (query.length > MAX_QUERY_LENGTH) {
    return { kind: 'invalid_query', reason: 'too_long' };
  }
  if (query.includes('\0') || !query.isWellFormed()) {
    return { kind: 'invalid_query', reason: 'nul' };
  }
  if (mode === 'content' && positiveTerms(query).length === 0) {
    return { kind: 'invalid_query', reason: 'no_positive_terms' };
  }
  return undefined;
}

/**
 * Where the first positive term is inside the best chunk: its document-relative line, and that
 * line as the excerpt. Without one there is no line, and the excerpt is the chunk's first line
 * with words.
 */
export function localizeMatch(
  query: string,
  chunkText: string | null,
  linesBefore: number,
): Pick<RankedWorkingBody, 'line' | 'excerpt'> {
  const chunk = chunkText ?? '';
  const [term] = positiveTerms(query);
  const found =
    term === undefined
      ? undefined
      : extractLines(chunk, new RegExp(escapeRegExp(term), 'i'), {
          maxCountPerFile: 1,
        }).matches[0];
  const shown =
    found?.text ?? chunk.split('\n').find((line) => line.trim() !== '') ?? '';
  return {
    line: found === undefined ? null : linesBefore + found.line,
    excerpt: shown.slice(0, EXCERPT_UNITS),
  };
}

/** The end of the token or quoted phrase at `index`, and the words it contributes. */
function readToken(
  query: string,
  index: number,
): { readonly end: number; readonly terms: readonly string[] } {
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

function words(text: string): string[] {
  return text.match(/[\p{L}\p{N}_]+/gu) ?? [];
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
