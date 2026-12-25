import { calculateDigest } from '@offscreen/text-versioning';
import { extractLines } from '../../src/lines/lines.rules.js';
import type {
  BodyMatcher,
  CandidateRow,
  IndexedPageRow,
  PageFetcher,
  StoredPageRow,
} from '../../src/reading/grep/grep.types.js';

interface Pager {
  readonly fetchPage: PageFetcher;
  /** The paths of each page that was read. */
  readonly pages: readonly (readonly string[])[];
}

/** A row whose document has its path as its id. */
export function makeCandidate(path: string, text: string): CandidateRow {
  return {
    documentId: path,
    versionId: `v-${path}`,
    path,
    text,
    utf8Bytes: Buffer.byteLength(text),
  };
}

/** A row of a page that names its body `text-1` and its size, and no text. */
export function makeStoredRow(text: string): StoredPageRow {
  return {
    documentId: 'p',
    versionId: 'v-p',
    path: 'p',
    textId: 'text-1',
    utf8Bytes: Buffer.byteLength(text),
    byteCut: false,
  };
}

/** A row of the search index whose text may differ from the committed body. */
export function makeIndexedRow(text: string, committed = text): IndexedPageRow {
  return { ...makeStoredRow(text), text, digest: calculateDigest(committed) };
}

/**
 * Pages over texts by path, given in path order, by the rule of the page statement: the rows after the
 * position while their size fits, and always the first.
 */
export function makePager(texts: Readonly<Record<string, string>>): Pager {
  const rows = Object.entries(texts).map(([path, text]) =>
    makeCandidate(path, text),
  );
  const pages: (readonly string[])[] = [];
  const fetchPage: PageFetcher = (after, size, maxBytes) => {
    const start = rows.findIndex(({ path }) => path === after?.path) + 1;
    const window = rows.slice(start, start + size);
    const count = Math.max(1, countFitting(window, maxBytes));
    const kept = window.slice(0, count);
    pages.push(kept.map(({ path }) => path));
    return Promise.resolve(
      kept.map((row, index) =>
        index === count - 1 && window.length > count
          ? { ...row, byteCut: true }
          : row,
      ),
    );
  };
  return { fetchPage, pages };
}

/** Matches on the thread of the test as the worker thread does. */
export function makeMatcher(pattern: RegExp): BodyMatcher {
  return {
    matchBody: (text, bounds) =>
      Promise.resolve(extractLines(text, pattern, bounds)),
  };
}

/** Matches one body and then fails. */
export function makeFailingMatcher(pattern: RegExp, error: Error): BodyMatcher {
  let asked = 0;
  return {
    matchBody: (text, bounds) => {
      asked += 1;
      return asked === 1
        ? makeMatcher(pattern).matchBody(text, bounds)
        : Promise.reject(error);
    },
  };
}

function countFitting(rows: readonly CandidateRow[], maxBytes: number): number {
  let bytes = 0;
  const over = rows.findIndex(({ utf8Bytes }) => {
    bytes += utf8Bytes;
    return bytes > maxBytes;
  });
  return over === -1 ? rows.length : over;
}
