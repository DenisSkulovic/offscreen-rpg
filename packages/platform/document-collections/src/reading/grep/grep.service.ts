import { UnsupportedGrepPatternError } from '@mastra/core/workspace';
import type { Tx } from '@offscreen/db';
import { calculateDigest } from '@offscreen/text-versioning';
import { normalizeMaskedIds } from '../../masks/mask.rules.js';
import { NOT_AVAILABLE } from '../../operations/operation.types.js';
import type { NotAvailable } from '../../operations/operation.types.js';
import { isStatementTimeout } from '../../operations/statement-timeout.rules.js';
import type { DocumentTextService } from '../../texts/document-text.service.js';
import type { EditionRepository } from '../../versions/edition.repository.js';
import type { EditionRef } from '../../versions/edition.types.js';
import type {
  BoundedMatcher,
  BoundedMatchOptions,
} from './bounded-matcher.state.js';
import { isPgNarrowable, toCandidateSql } from './dialect.rules.js';
import { toScanOptions } from './grep-options.mapper.js';
import type { GrepEditionOptions } from './grep-options.mapper.js';
import { buildCandidateWhere } from './grep-page.mapper.js';
import type { GrepPageRepository } from './grep-page.repository.js';
import { GrepTally } from './grep-tally.state.js';
import {
  BoundedMatchStopped,
  DecodeDeadlineError,
  GrepMaskError,
} from './grep.errors.js';
import { decodeBatches } from './grep.rules.js';
import type {
  CandidateRow,
  GrepEditionResult,
  IncompleteReason,
  PageCursor,
  PageFetcher,
  PageQuery,
  PageScope,
  ScanOptions,
} from './grep.types.js';
import type { MatchWorkerClient } from './match-worker.client.js';

type StoredRow = CandidateRow & {
  readonly textId: string;
  readonly digest: string;
};

/** The longest accepted pattern (the dialect bound). */
const MAX_GREP_PATTERN_LENGTH = 1000;

/**
 * Exact text search of one edition in the caller's snapshot: pages in a fixed order (path `C`,
 * document id), each within the time that remains, each body matched by the operation's worker
 * matcher, so one call always yields the same prefix. The only non-structural bound is the
 * statement timeout, which surfaces from a page as a 57014 error and is reported, not hidden.
 */
export class GrepService {
  constructor(
    private readonly editions: Pick<
      EditionRepository,
      'exists' | 'isIndexed' | 'readIsolationLevel'
    >,
    private readonly pages: Pick<
      GrepPageRepository,
      'setStatementTimeout' | 'listIndexed' | 'listOnDemand'
    >,
    private readonly texts: Pick<DocumentTextService, 'readBodies'>,
    private readonly workers: Pick<MatchWorkerClient, 'startMatcher'>,
  ) {}

  /**
   * The caller holds the REPEATABLE READ transaction in which it authorized the read (one
   * snapshot, so a concurrent edit's prune can never hide an indexed text); any other
   * isolation level is refused. An edition that does not exist is `not_available` (DC-57),
   * as in search. It reads nothing outside the edition scope (and the optional `path` under
   * it). An indexed edition is narrowed and read from `collection_search_text`; any other
   * edition is decoded page by page with no narrowing.
   */
  async grepEdition(
    tx: Tx,
    ref: EditionRef,
    options: GrepEditionOptions,
  ): Promise<GrepEditionResult | NotAvailable> {
    if (options.pattern.length > MAX_GREP_PATTERN_LENGTH) {
      throw new UnsupportedGrepPatternError(
        options.pattern,
        `pattern longer than ${String(MAX_GREP_PATTERN_LENGTH)} characters`,
      );
    }
    const predicate = toCandidateSql(options.pattern, options.caseSensitive);
    const masked = normalizeMaskedIds(options.maskedDocumentIds);
    if (!masked.ok) {
      throw new GrepMaskError(masked.reason, options.path);
    }
    if (!(await this.requireSnapshot(tx, ref))) {
      return NOT_AVAILABLE;
    }
    const source = (await this.editions.isIndexed(tx, ref))
      ? 'indexed'
      : 'on-demand';
    const narrowing =
      source === 'indexed' &&
      isPgNarrowable(options.pattern, options.caseSensitive)
        ? predicate
        : undefined;
    const scope: PageScope = {
      where: buildCandidateWhere(ref, options.path, masked.ids, narrowing),
      source,
      collectionId: ref.collectionId,
      deadlineAt: options.deadlineAt,
      signal: options.signal,
    };
    return await this.scanPages(
      this.fetcherFor(tx, scope),
      toScanOptions(options),
    );
  }

  /** The matcher of one grep operation: a permit, then one worker thread. */
  async boundedMatch(options: BoundedMatchOptions): Promise<BoundedMatcher> {
    return await this.workers.startMatcher(options);
  }

  /** The bounded page loop over the pages `fetchPage` answers. */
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

  /** Refuses anything but a REPEATABLE READ snapshot; false when the edition does not exist. */
  private async requireSnapshot(tx: Tx, ref: EditionRef): Promise<boolean> {
    const level = await this.editions.readIsolationLevel(tx);
    if (level !== 'repeatable read') {
      throw new Error(
        `grepEdition requires a REPEATABLE READ transaction, found ${level}`,
      );
    }
    return await this.editions.exists(tx, ref);
  }

  /**
   * The fetcher of one edition's pages. A savepoint per page: a statement timeout aborts only
   * the page, so the enclosing transaction stays usable and commits.
   */
  private fetcherFor(tx: Tx, scope: PageScope): PageFetcher {
    return (after, size, maxBytes) =>
      tx.transaction((page) =>
        this.fetch(page, scope, {
          where: scope.where,
          after,
          size,
          maxBytes,
        }),
      );
  }

  private async fetch(
    page: Tx,
    scope: PageScope,
    q: PageQuery,
  ): Promise<CandidateRow[]> {
    await this.budget(page, scope);
    return scope.source === 'indexed'
      ? await this.verify(page, scope, await this.pages.listIndexed(page, q))
      : await this.decode(page, scope, q);
  }

  /** Whether the operation was aborted or its `performance.now()` deadline has passed. */
  private isOutOfTime(scope: PageScope): boolean {
    return (
      scope.signal?.aborted === true || performance.now() >= scope.deadlineAt
    );
  }

  /** Bounds the page's statements by the time that remains; none remaining stops before the query. */
  private async budget(page: Tx, scope: PageScope): Promise<void> {
    if (this.isOutOfTime(scope)) {
      throw new DecodeDeadlineError();
    }
    const remaining = Math.max(
      1,
      Math.floor(scope.deadlineAt - performance.now()),
    );
    await this.pages.setStatementTimeout(page, remaining);
  }

  /** The on-demand page's bodies, decoded in bounded batches; missing text is a failure. */
  private async decode(
    page: Tx,
    scope: PageScope,
    q: PageQuery,
  ): Promise<CandidateRow[]> {
    const rows = await this.pages.listOnDemand(page, q);
    const texts = new Map<string, string>();
    for (const batch of decodeBatches(rows)) {
      if (this.isOutOfTime(scope)) {
        throw new DecodeDeadlineError();
      }
      for (const [textId, text] of await this.texts.readBodies(
        page,
        scope.collectionId,
        batch,
      )) {
        texts.set(textId, text);
      }
    }
    return rows.map(({ textId, ...row }): CandidateRow => {
      const text = texts.get(textId);
      if (text === undefined) {
        throw new Error('document text is missing');
      }
      return { ...row, text };
    });
  }

  /**
   * Indexed text is derived, never the authority for returned text (DC-145, DC-146): a text that does
   * not hash to its digest is replaced by its committed body, decoded and verified by
   * the body reader (DC-76), and counted at its own size against the scan budget (DC-90).
   */
  private async verify(
    page: Tx,
    scope: PageScope,
    rows: readonly StoredRow[],
  ): Promise<CandidateRow[]> {
    const stale = rows
      .filter((row) => calculateDigest(row.text) !== row.digest)
      .map((row) => row.textId);
    if (stale.length === 0) {
      return [...rows];
    }
    if (this.isOutOfTime(scope)) {
      throw new DecodeDeadlineError();
    }
    const committed = await this.texts.readBodies(
      page,
      scope.collectionId,
      stale,
    );
    return rows.map((row) => {
      const text = committed.get(row.textId);
      return text === undefined
        ? row
        : { ...row, text, utf8Bytes: Buffer.byteLength(text) };
    });
  }

  /** The next page, or why the scan stops before it: an abort or the time budget. */
  private async nextPage(
    fetchPage: PageFetcher,
    scan: ScanOptions,
    after: PageCursor | undefined,
  ): Promise<readonly CandidateRow[] | IncompleteReason> {
    if (this.isAborted(scan.signal)) {
      return 'aborted';
    }
    if (performance.now() >= scan.deadlineAt) {
      return 'statement_timeout';
    }
    try {
      return await fetchPage(after, scan.pageSize, scan.pageMaxBytes);
    } catch (error) {
      if (isStatementTimeout(error)) {
        return this.isAborted(scan.signal) ? 'aborted' : 'statement_timeout';
      }
      throw error;
    }
  }

  /** A method, so a signal that aborts during an await is not narrowed to `false`. */
  private isAborted(signal: AbortSignal | undefined): boolean {
    return signal?.aborted === true;
  }

  /** Matches one page into the tally: `done` at the caller's cap, a reason at a scan bound. */
  private async scanPage(
    page: readonly CandidateRow[],
    scan: ScanOptions,
    tally: GrepTally,
  ): Promise<'done' | IncompleteReason | undefined> {
    for (const row of page) {
      if (!tally.admit(row)) {
        return 'scan_bytes';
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
        return error.reason === 'deadline' ? 'statement_timeout' : error.reason;
      }
      throw error;
    }
  }
}
