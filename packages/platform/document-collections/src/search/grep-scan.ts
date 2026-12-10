// The bounded page loop of grep: pages in a fixed order, each body matched by the operation's
// worker matcher, stopped by the caller's caps or a scan bound (reported, never hidden).
import { BoundedMatchStopped, type BoundedMatcher } from './bounded-match.js';
import {
  QUERY_CANCELED,
  type CandidateRow,
  type PageCursor,
  type PageFetcher,
} from './grep-pages.js';
import type { ExtractedLines, GrepLineMatch } from './lines.js';

/** Why a scan stopped before the whole scope was examined. */
export type IncompleteReason =
  'scan-bytes' | 'statement-timeout' | 'aborted' | 'resource';

/** The worker matcher of one grep operation, shared by every scan of that operation. */
export type BodyMatcher = Pick<BoundedMatcher, 'matchBody'>;

/** One matching document, identified by the row that was read. */
export interface GrepEditionMatch {
  readonly documentId: string;
  readonly versionId: string;
  /** Logical path in the edition. */
  readonly path: string;
  readonly matches: GrepLineMatch[];
}

export interface GrepEditionResult {
  readonly kind: 'ok';
  readonly results: GrepEditionMatch[];
  /** Set when a scan bound stopped the search. A caller-requested match cap is NOT incomplete. */
  readonly incomplete: IncompleteReason | undefined;
}

/** A function, so a signal that aborts during an await is not narrowed to `false`. */
const isAborted = (signal: AbortSignal | undefined): boolean =>
  signal?.aborted === true;

const isStatementTimeout = (error: unknown): boolean => {
  for (
    let e = error as { code?: unknown; cause?: unknown } | undefined, d = 0;
    e && d < 5;
    d++
  ) {
    if (e.code === QUERY_CANCELED) {
      return true;
    }
    e = e.cause as typeof e;
  }
  return false;
};

export interface ScanOptions {
  readonly maxCountPerFile?: number | undefined;
  readonly maxTotalMatches?: number | undefined;
  readonly contextLines?: number | undefined;
  readonly maxScanBytes: number;
  readonly pageSize: number;
  readonly pageMaxBytes: number;
  readonly matcher: BodyMatcher;
  readonly deadlineAt: number;
  readonly signal?: AbortSignal | undefined;
}

/** The next page, or why the scan stops before it: an abort or the time budget. */
async function nextPage(
  fetchPage: PageFetcher,
  scan: ScanOptions,
  after: PageCursor | undefined,
): Promise<readonly CandidateRow[] | IncompleteReason> {
  if (isAborted(scan.signal)) {
    return 'aborted';
  }
  if (performance.now() >= scan.deadlineAt) {
    return 'statement-timeout';
  }
  try {
    return await fetchPage(after, scan.pageSize, scan.pageMaxBytes);
  } catch (error) {
    if (isStatementTimeout(error)) {
      return isAborted(scan.signal) ? 'aborted' : 'statement-timeout';
    }
    throw error;
  }
}

/** One body's matches within the remaining caps, or why the matcher stopped. */
async function matchRow(
  scan: ScanOptions,
  text: string,
  remaining: number,
): Promise<ExtractedLines | IncompleteReason> {
  try {
    return await scan.matcher.matchBody(text, {
      ...(scan.maxCountPerFile === undefined
        ? {}
        : { maxCountPerFile: scan.maxCountPerFile }),
      ...(Number.isFinite(remaining) ? { maxTotalMatches: remaining } : {}),
      ...(scan.contextLines === undefined
        ? {}
        : { contextLines: scan.contextLines }),
    });
  } catch (error) {
    if (error instanceof BoundedMatchStopped) {
      return error.reason === 'deadline' ? 'statement-timeout' : error.reason;
    }
    throw error;
  }
}

interface ScanState {
  readonly results: GrepEditionMatch[];
  scanned: number;
  remaining: number;
}

/** Matches one page into `state`: `done` at the caller's cap, a reason at a scan bound. */
async function scanPage(
  page: readonly CandidateRow[],
  scan: ScanOptions,
  state: ScanState,
): Promise<'done' | IncompleteReason | undefined> {
  for (const row of page) {
    if (state.scanned + row.utf8Bytes > scan.maxScanBytes) {
      return 'scan-bytes';
    }
    state.scanned += row.utf8Bytes;
    const extracted = await matchRow(scan, row.text, state.remaining);
    if (typeof extracted === 'string') {
      return extracted;
    }
    if (extracted.matches.length > 0) {
      state.results.push({
        documentId: row.documentId,
        versionId: row.versionId,
        path: row.path,
        matches: extracted.matches,
      });
      state.remaining -= extracted.matches.length;
    }
    // The caller's own cap: done, and not incomplete.
    if (state.remaining <= 0 || extracted.truncatedBy === 'maxTotalMatches') {
      return 'done';
    }
  }
  return undefined;
}

/**
 * The bounded page loop. Order is fixed (path `C`, document id), so one call always
 * yields the same prefix; the only non-structural bound is the statement timeout,
 * which surfaces from the fetcher as a 57014 error and is reported, not hidden.
 */
export async function scanPages(
  fetchPage: PageFetcher,
  scan: ScanOptions,
): Promise<GrepEditionResult> {
  const state: ScanState = {
    results: [],
    scanned: 0,
    remaining: scan.maxTotalMatches ?? Infinity,
  };
  const end = (incomplete?: IncompleteReason): GrepEditionResult => ({
    kind: 'ok',
    results: state.results,
    incomplete,
  });
  let after: PageCursor | undefined;
  if (state.remaining <= 0) {
    return end();
  }
  for (;;) {
    const page = await nextPage(fetchPage, scan, after);
    if (typeof page === 'string') {
      return end(page);
    }
    const stop = await scanPage(page, scan, state);
    if (stop !== undefined) {
      return end(stop === 'done' ? undefined : stop);
    }
    const last = page.at(-1);
    if (
      last === undefined ||
      (page.length < scan.pageSize && last.byteCut !== true)
    ) {
      return end();
    }
    after = { path: last.path, documentId: last.documentId };
  }
}
