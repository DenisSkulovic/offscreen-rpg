import { isStatementTimeout } from '../search/statement-timeout.rules.js';
import { GrepTally } from './grep-tally.state.js';
import { BoundedMatchStopped } from './grep.errors.js';
import type {
  CandidateRow,
  GrepEditionResult,
  IncompleteReason,
  PageCursor,
  PageFetcher,
  ScanOptions,
} from './grep.types.js';

/** A function, so a signal that aborts during an await is not narrowed to `false`. */
const isAborted = (signal: AbortSignal | undefined): boolean =>
  signal?.aborted === true;

/**
 * The bounded page loop of grep: pages in a fixed order (path `C`, document id), each body
 * matched by the operation's worker matcher, so one call always yields the same prefix. The
 * only non-structural bound is the statement timeout, which surfaces from the fetcher as a
 * 57014 error and is reported, not hidden.
 */
export class GrepScanService {
  async scanPages(
    fetchPage: PageFetcher,
    scan: ScanOptions,
  ): Promise<GrepEditionResult> {
    const tally = new GrepTally(scan);
    let after: PageCursor | undefined;
    if (tally.isFull) {
      return tally.toResult();
    }
    for (;;) {
      const page = await this.nextPage(fetchPage, scan, after);
      if (typeof page === 'string') {
        return tally.toResult(page);
      }
      const stop = await this.scanPage(page, scan, tally);
      if (stop !== undefined) {
        return tally.toResult(stop === 'done' ? undefined : stop);
      }
      const last = page.at(-1);
      if (
        last === undefined ||
        (page.length < scan.pageSize && last.byteCut !== true)
      ) {
        return tally.toResult();
      }
      after = { path: last.path, documentId: last.documentId };
    }
  }

  /** The next page, or why the scan stops before it: an abort or the time budget. */
  private async nextPage(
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

  /** Matches one page into the tally: `done` at the caller's cap, a reason at a scan bound. */
  private async scanPage(
    page: readonly CandidateRow[],
    scan: ScanOptions,
    tally: GrepTally,
  ): Promise<'done' | IncompleteReason | undefined> {
    for (const row of page) {
      if (!tally.admit(row)) {
        return 'scan-bytes';
      }
      const extracted = await this.matchRow(scan, row.text, tally);
      if (typeof extracted === 'string') {
        return extracted;
      }
      tally.record(row, extracted);
      // The caller's own cap: done, and not incomplete.
      if (tally.isFull || extracted.truncatedBy === 'maxTotalMatches') {
        return 'done';
      }
    }
    return undefined;
  }

  /** One body's matches within the remaining caps, or why the matcher stopped. */
  private async matchRow(scan: ScanOptions, text: string, tally: GrepTally) {
    try {
      return await scan.matcher.matchBody(text, tally.nextBounds());
    } catch (error) {
      if (error instanceof BoundedMatchStopped) {
        return error.reason === 'deadline' ? 'statement-timeout' : error.reason;
      }
      throw error;
    }
  }
}
