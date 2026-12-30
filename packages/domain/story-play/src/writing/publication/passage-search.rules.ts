import { cutPage } from '@offscreen/agents/composition';
import { matchText, type MatchedLine } from '@offscreen/document-collections';

/** SP-413: how one search reads the passages and what it lists. */
export const SEARCH_GROUP = 50;
const MAX_SEARCHED = 1000;
const MAX_TEXT_BYTES = 32 * 1024 * 1024;
const MAX_MATCHES = 10;
const EXCERPT_UNITS = 200;
/** How much of its paragraph an excerpt shows before the word it was cut for. */
const LEAD_UNITS = 60;

/** A passage a search reads; without its words when they cannot be read. */
export interface ReadPassage {
  readonly number: number;
  readonly title: string;
  readonly text?: string | undefined;
}

export interface PassageMatch {
  readonly number: number;
  readonly title?: string;
  /** Where the best paragraph starts, as `passage_read` takes it. */
  readonly offset: number;
  readonly excerpt: string;
}

export interface PassageSearchResult {
  readonly matches: readonly PassageMatch[];
  readonly found: number;
  /** The number to search below for the passages that were not read. */
  readonly next?: number;
  readonly unread?: readonly number[];
}

interface RankedMatch {
  readonly held: number;
  readonly inParagraph: number;
  readonly match: PassageMatch;
}

/** What a search has read so far, from the newest passage back. */
export interface SearchProgress {
  /** Every passage read has this number or a higher one. */
  readonly before: number;
  /** Whether passages with a lower number are there. */
  readonly older: boolean;
  readonly searched: number;
  readonly textBytes: number;
  readonly found: number;
  readonly best: readonly RankedMatch[];
  readonly unread: readonly number[];
}

export function startSearch(before: number): SearchProgress {
  return {
    before,
    older: before > 1,
    searched: 0,
    textBytes: 0,
    found: 0,
    best: [],
    unread: [],
  };
}

/** SP-413: whether the next group is read. */
export function goesOnSearching(progress: SearchProgress): boolean {
  return (
    progress.older &&
    progress.searched < MAX_SEARCHED &&
    progress.textBytes <= MAX_TEXT_BYTES
  );
}

/** A group as it was read, newest first: its matches, its unread numbers and what is left. */
export function addPassages(
  progress: SearchProgress,
  words: readonly string[],
  group: readonly ReadPassage[],
): SearchProgress {
  const matches = group.flatMap((passage) => rankPassage(words, passage));
  const oldest = group.at(-1)?.number ?? progress.before;
  return {
    before: oldest,
    older: group.length === SEARCH_GROUP && oldest > 1,
    searched: progress.searched + group.length,
    textBytes: progress.textBytes + countBytes(group),
    found: progress.found + matches.length,
    best: [...progress.best, ...matches]
      .toSorted(compareMatches)
      .slice(0, MAX_MATCHES),
    unread: [
      ...progress.unread,
      ...group
        .filter((passage) => passage.text === undefined)
        .map((passage) => passage.number),
    ],
  };
}

/** SP-409 to SP-411: what the Storyteller is answered. */
export function toSearchResult(progress: SearchProgress): PassageSearchResult {
  return {
    matches: progress.best.map((ranked) => ranked.match),
    found: progress.found,
    ...(progress.older && { next: progress.before }),
    ...(progress.unread.length > 0 && { unread: progress.unread }),
  };
}

/** SP-406: a passage that holds a word of the query, with what it is ordered by; else nothing. */
function rankPassage(
  words: readonly string[],
  { number, title, text = '' }: ReadPassage,
): RankedMatch[] {
  const { held, line } = matchText(words, text);
  if (line === null) {
    return [];
  }
  const match = {
    number,
    ...(title !== '' && { title }),
    offset: line.start,
    excerpt: cutExcerpt(text, line),
  };
  return [{ held, inParagraph: line.held, match }];
}

/** SP-406: more different words, then more of them in one paragraph, then the later passage. */
function compareMatches(first: RankedMatch, second: RankedMatch): number {
  return (
    second.held - first.held ||
    second.inParagraph - first.inParagraph ||
    second.match.number - first.match.number
  );
}

/** SP-409: the paragraph around the first word found in it, never half a character. */
function cutExcerpt(text: string, { start, wordStart }: MatchedLine): string {
  const end = text.indexOf('\n', start);
  const paragraph = text.slice(start, end === -1 ? undefined : end);
  const from = Math.max(
    0,
    Math.min(wordStart - start - LEAD_UNITS, paragraph.length - EXCERPT_UNITS),
  );
  // An excerpt that would begin inside a character begins after it, so that its end stays.
  const inside = (paragraph.codePointAt(from - 1) ?? 0) > 0xffff && from > 0;
  return cutPage(paragraph, EXCERPT_UNITS, inside ? from + 1 : from).text;
}

function countBytes(group: readonly ReadPassage[]): number {
  return group.reduce(
    (sum, passage) => sum + Buffer.byteLength(passage.text ?? ''),
    0,
  );
}
