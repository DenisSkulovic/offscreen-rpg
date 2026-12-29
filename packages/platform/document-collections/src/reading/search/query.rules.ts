import type {
  InvalidQuery,
  RankedWorkingBody,
  SearchMode,
} from './search.types.js';

export const MAX_QUERY_LENGTH = 1000;
const EXCERPT_UNITS = 200;

const MAX_QUERY_WORDS = 32;
/** A shorter word is compared whole: as a prefix it would match nearly every text (DC-172). */
const PREFIX_FROM = 3;
/** DC-172: a run of letters and digits, joined runs included, as PostgreSQL keeps them together. */
const WORD =
  /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[./@][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu;

/** DC-177: the `s` of `Mira's` or the `t` of `don't`, which would match every such ending. */
const APOSTROPHE_TAIL =
  /(?<=[\p{L}\p{M}\p{N}])['’]\p{L}(?![\p{L}\p{M}\p{N}])/gu;
const DIGITS = /^\p{N}+$/u;

/** The different words of a query, in their order, without regard to letter case (DC-172). */
export function listQueryWords(query: string): string[] {
  return [...new Set(words(query.replaceAll(APOSTROPHE_TAIL, ' ')))];
}

/**
 * Each word of a query as a `tsquery` term. A word holds letters, digits and the joiners alone,
 * so no character of a query can be read as an operator.
 */
export function listQueryTerms(query: string): string[] {
  return listQueryWords(query).map(toTerm);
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
  return mode === 'content' ? refuseWords(listQueryWords(query)) : undefined;
}

/**
 * The first line of the best chunk that holds the most words of the query: its document-relative
 * number, and that line as the excerpt. Where no line holds one there is no number, and the
 * excerpt is the chunk's first line with words.
 */
export function localizeMatch(
  query: string,
  chunkText: string | null,
  linesBefore: number,
): Pick<RankedWorkingBody, 'line' | 'excerpt'> {
  const lines = (chunkText ?? '').split('\n');
  const asked = listQueryWords(query);
  const held = lines.map((line) => countHeld(asked, words(line)));
  const most = Math.max(0, ...held);
  const found = most === 0 ? -1 : held.indexOf(most);
  const shown = lines[found] ?? lines.find((line) => line.trim() !== '') ?? '';
  return {
    line: found === -1 ? null : linesBefore + found + 1,
    excerpt: shown.slice(0, EXCERPT_UNITS),
  };
}

function refuseWords(asked: readonly string[]): InvalidQuery | undefined {
  if (asked.length === 0) {
    return { kind: 'invalid_query', reason: 'no_words' };
  }
  return asked.length > MAX_QUERY_WORDS
    ? { kind: 'invalid_query', reason: 'too_many_words' }
    : undefined;
}

/** How many of the words asked for a line holds, whole or as the beginning of a longer one. */
function countHeld(asked: readonly string[], line: readonly string[]): number {
  return asked.filter((word) =>
    line.some((found) =>
      isPrefix(word) ? found.startsWith(word) : found === word,
    ),
  ).length;
}

/**
 * One word as one term. PostgreSQL keeps a number after a hyphen with the hyphen, as `-03` of
 * `2024-03-05`, so a word of digits asks for that too (DC-178). A line's words need no such care:
 * `WORD` leaves the hyphen out.
 */
function toTerm(word: string): string {
  const mark = isPrefix(word) ? ':*' : '';
  const term = `'${word}'${mark}`;
  return DIGITS.test(word) ? `${term} | '-${word}'${mark}` : term;
}

function isPrefix(word: string): boolean {
  return Array.from(word).length >= PREFIX_FROM;
}

function words(text: string): string[] {
  return text.toLowerCase().match(WORD) ?? [];
}
