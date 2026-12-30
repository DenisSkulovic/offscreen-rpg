import type {
  InvalidQuery,
  MatchedLine,
  QueryReading,
  RankedWorkingBody,
  SearchMode,
  TextMatch,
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

/** DC-179: the words to compare with `matchText`, or why a content search refuses the query. */
export function readQuery(query: string): QueryReading {
  return (
    validateQuery(query, 'content') ?? {
      kind: 'ok',
      words: listQueryWords(query),
    }
  );
}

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
  const best = matchText(listQueryWords(query), chunkText ?? '').line;
  const shown =
    (best && lines[best.index]) ??
    lines.find((line) => line.trim() !== '') ??
    '';
  return {
    line: best ? linesBefore + best.index + 1 : null,
    excerpt: shown.slice(0, EXCERPT_UNITS),
  };
}

/**
 * DC-180: how many of a query's words a text holds, and its first line that holds the most.
 * Offsets are UTF-16 units from the start of the text.
 */
export function matchText(asked: readonly string[], text: string): TextMatch {
  const held = new Set<string>();
  let best: MatchedLine | null = null;
  let start = 0;
  for (const [index, line] of text.split('\n').entries()) {
    const hits = findHeld(asked, line);
    for (const hit of hits) {
      held.add(hit.word);
    }
    if (hits.length > (best?.held ?? 0)) {
      const first = Math.min(...hits.map((hit) => hit.at));
      best = { index, start, held: hits.length, wordStart: start + first };
    }
    start += line.length + 1;
  }
  return { held: held.size, line: best };
}

function refuseWords(asked: readonly string[]): InvalidQuery | undefined {
  if (asked.length === 0) {
    return { kind: 'invalid_query', reason: 'no_words' };
  }
  return asked.length > MAX_QUERY_WORDS
    ? { kind: 'invalid_query', reason: 'too_many_words' }
    : undefined;
}

/**
 * The words asked for that a line holds, whole or as the beginning of a longer one, each with
 * the offset of the first word of the line that holds it.
 */
function findHeld(
  asked: readonly string[],
  line: string,
): { readonly word: string; readonly at: number }[] {
  const inLine = Array.from(line.matchAll(WORD), (found) => ({
    word: found[0].toLowerCase(),
    at: found.index,
  }));
  return asked.flatMap((word) => {
    const first = inLine.find((found) =>
      isPrefix(word) ? found.word.startsWith(word) : found.word === word,
    );
    return first ? [{ word, at: first.at }] : [];
  });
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
