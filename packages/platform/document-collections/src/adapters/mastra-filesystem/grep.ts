import {
  FilesystemError,
  UnsupportedGrepPatternError,
  type FilesystemGrepResult,
} from '@mastra/core/workspace';
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { readTexts } from '../../content/content.js';
import {
  collectionContent,
  collectionDocumentVersion,
  collectionSearchText,
} from '../../db/tables.js';
import { liveAt, type EditionRef } from '../../editions/read.js';
import { toCandidateSql } from '../../search/dialect.js';
import { BoundedMatchStopped } from '../../search/bounded-match.js';
import {
  extractLines,
  type ExtractedLines,
  type LineBounds,
} from '../../search/lines.js';
import { maskedOut, normalizeMaskedIds } from '../../search/mask.js';
import { isIndexedEdition } from '../../search/search.js';

/** Mastra's own host-side grep refuses longer patterns; the provider agrees. */
export const MAX_GREP_PATTERN_LENGTH = 1000;
export const DEFAULT_MAX_SCAN_BYTES = 64 * 1024 * 1024;
/** Large pages in rows (one statement execution per page), bounded in bytes below. */
export const DEFAULT_PAGE_SIZE = 500;
/** UTF-8 bytes of bodies one page may carry (at least its first row, whatever its size). */
export const DEFAULT_PAGE_MAX_BYTES = 32 * 1024 * 1024;
/** PostgreSQL `query_canceled`, raised by `statement_timeout`. */
const QUERY_CANCELED = '57014';

/** Why a scan stopped before the whole scope was examined. */
export type IncompleteReason =
  'scan-bytes' | 'statement-timeout' | 'aborted' | 'resource';

/**
 * Matches one body. The default is the synchronous `extractLines`; a bounded caller passes
 * the `matchBody` of a `boundedMatch` worker, which rejects with `BoundedMatchStopped`.
 */
export type BodyMatcher = (
  text: string,
  bounds: LineBounds,
) => Promise<ExtractedLines>;

export interface GrepLimits {
  /** UTF-8 bytes of candidate bodies examined in JavaScript. Default 64 MiB. */
  readonly maxScanBytes?: number;
  readonly statementTimeoutMs: number;
}

export interface GrepEditionOptions {
  readonly pattern: string;
  /**
   * Logical path of the file or directory root ('' = whole edition), as produced by
   * `toLogicalPath`. A path no document can have is the caller's "no results".
   */
  readonly path: string;
  readonly caseSensitive: boolean;
  readonly maxCountPerFile?: number | undefined;
  readonly maxTotalMatches?: number | undefined;
  readonly contextLines?: number | undefined;
  /** Documents excluded before ranking, limits and counting (Story Play overlay). */
  readonly maskedDocumentIds?: ReadonlySet<string>;
  readonly limits?: GrepLimits;
  readonly pageSize?: number;
  readonly pageMaxBytes?: number;
  /** Absolute `performance.now()` end of the operation: each page runs under the remaining time. */
  readonly deadlineAt?: number;
  /** Abort ends the scan as `aborted` (a canceled in-flight query is reported the same way). */
  readonly signal?: AbortSignal;
  /** Bounded worker matching; its regex must be the pattern's (`g`, or `gi` when case-insensitive). */
  readonly matcher?: BodyMatcher;
}

/** One matching document: Mastra's shape plus the identity of the row that was read. */
export type GrepEditionMatch = FilesystemGrepResult & {
  readonly documentId: string;
  /** Logical path in the edition; `path` is relative to the search root. */
  readonly documentPath: string;
};

export interface GrepEditionResult {
  readonly results: GrepEditionMatch[];
  /** Set when a scan bound stopped the search. A caller-requested match cap is NOT incomplete. */
  readonly incomplete: IncompleteReason | undefined;
}

function incompleteMessage(reason: IncompleteReason): string {
  switch (reason) {
    case 'scan-bytes':
      return 'grep stopped: the scan-byte bound was reached before the whole scope was searched; narrow the path or pattern';
    case 'statement-timeout':
      return 'grep stopped: the statement timeout was reached before the whole scope was searched; narrow the path or pattern';
    case 'aborted':
    case 'resource':
      return `grep stopped: ${reason} before the whole scope was searched; narrow the path or pattern`;
  }
}

/**
 * Thrown by the Mastra-facing `grep` when a scan bound stopped the search. Mastra 1.82.0's
 * `grep()` return type has no `incomplete` channel, so a silent prefix would look like a
 * complete answer. NOTE: Mastra's tool catches every error from a native `grep` and falls
 * back to its own host-side walk (60 s budget, 1,000-match cap), so the error text is only
 * logged there; the structured flag is available to direct callers of `grepEdition`.
 */
export class GrepIncompleteError extends FilesystemError {
  constructor(
    readonly reason: IncompleteReason,
    path: string,
  ) {
    super(incompleteMessage(reason), 'GREP_INCOMPLETE', path);
    this.name = 'GrepIncompleteError';
  }
}

/**
 * Thrown before any query when `maskedDocumentIds` is over the cap or holds a non-UUID id:
 * search and history return the same reasons as an `invalid-query` refusal, grep has no
 * refusal channel, so it throws. A mask is never dropped or half applied.
 */
export class GrepMaskError extends FilesystemError {
  constructor(
    readonly reason: 'too-many-masked' | 'invalid-masked-id',
    path: string,
  ) {
    super(
      `grep refused: ${reason} in maskedDocumentIds`,
      'GREP_INVALID_MASK',
      path,
    );
    this.name = 'GrepMaskError';
  }
}

/**
 * Whether the PostgreSQL regex may be used as a candidate filter. It must never be
 * NARROWER than the JavaScript matcher, and two engine differences can make it so:
 * - PostgreSQL counts an astral character as one character, JavaScript without the `u`
 *   flag as two code units, so a pattern containing an unescaped `.` or a negated
 *   bracket (`[^`) can match in JS where PostgreSQL does not;
 * - case-insensitive matching folds non-ASCII letters differently (`~*` vs `/i`).
 * In those cases every scope member is a candidate (still bounded by the scan limits).
 * Brackets are skipped as units: `.` inside `[...]` is a literal in both engines.
 */
export function isPgNarrowable(
  pattern: string,
  caseSensitive: boolean,
): boolean {
  if (
    !caseSensitive &&
    [...pattern].some((ch) => (ch.codePointAt(0) ?? 0) > 0x7f)
  ) {
    return false;
  }
  // Without the `u` flag JavaScript sees an astral character as two code units (a bracket
  // `[🚀a]{2}` or `🚀{2}` matches one emoji there), PostgreSQL as one character.
  if (/[\ud800-\udfff]/.test(pattern)) {
    return false;
  }
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') {
      i++;
    } else if (c === '.') {
      return false;
    } else if (c === '[') {
      if (pattern[i + 1] === '^') {
        return false;
      }
      const close = pattern.indexOf(']', i + 1);
      if (close === -1) {
        return false;
      }
      i = close;
    }
  }
  return true;
}

/**
 * Where-clause of the candidate query: edition scope, optional path scope, masking,
 * and (only when narrowable) the PostgreSQL regex over the whole body. Narrowing reads
 * `collection_search_text`, so it exists only for an indexed edition.
 */
export function buildCandidateWhere(
  ref: EditionRef,
  scope: string,
  maskedDocumentIds: ReadonlySet<string>,
  narrowing: { source: string; operator: '~' | '~*' } | undefined,
): SQL | undefined {
  const path = collectionDocumentVersion.path;
  return and(
    liveAt(ref),
    scope === ''
      ? undefined
      : sql`(${path} = ${scope} or starts_with(${path}, ${`${scope}/`}))`,
    maskedOut(collectionDocumentVersion.documentId, maskedDocumentIds),
    narrowing === undefined
      ? undefined
      : sql`${collectionSearchText.text} ${sql.raw(narrowing.operator)} ${narrowing.source}`,
  );
}

/** Where a page's text comes from: the search projection, or decoded from content rows. */
export type PageSource = 'indexed' | 'on-demand';

export interface CandidateRow {
  readonly documentId: string;
  readonly path: string;
  readonly text: string;
  readonly utf8Bytes: number;
  /** Set on a page's last row when the page byte cap (not the row limit) dropped later rows. */
  readonly byteCut?: boolean;
}

export interface PageCursor {
  readonly path: string;
  readonly documentId: string;
}

/**
 * Fetches the next page after `after`, ordered by path (`C`) then document id: at most
 * `size` rows whose running body-byte total stays within `maxBytes`, but always at least
 * the first row. When the byte cap stops a page, its last row has `byteCut`.
 */
export type PageFetcher = (
  after: PageCursor | undefined,
  size: number,
  maxBytes: number,
) => Promise<readonly CandidateRow[]>;

/**
 * The page statement: the keyset-ordered `size` rows (masking and scope already in
 * `where`) with a running byte total over that order; rows are kept while the total is
 * within the budget, plus always the first. Only ids, path, size and the body hash travel
 * through the limit and the window; the body text is joined for the kept rows alone, so
 * a page never sorts or windows megabytes of text. The cap is applied to the
 * already-limited prefix, so the window never runs over the whole candidate set.
 * An `indexed` page reads sizes and text from `collection_search_text`; an `on-demand`
 * page reads `byte_length` from `collection_content` and selects the body digest, no text
 * (the fetcher decodes it with `readTexts`).
 */
function pageWindow(
  page: Tx,
  where: SQL | undefined,
  after: PageCursor | undefined,
  size: number,
  maxBytes: number,
  source: PageSource,
) {
  const indexed = source === 'indexed';
  const sizeColumn = indexed
    ? collectionSearchText.utf8Bytes
    : collectionContent.byteLength;
  const path = sql`${collectionDocumentVersion.path} collate "C"`;
  const ordered = page
    .select({
      collectionId: collectionDocumentVersion.collectionId,
      documentId: collectionDocumentVersion.documentId,
      path: collectionDocumentVersion.path,
      bodySha256: collectionDocumentVersion.bodySha256,
      utf8Bytes: sizeColumn,
    })
    .from(collectionDocumentVersion)
    .innerJoin(
      indexed ? collectionSearchText : collectionContent,
      and(
        eq(
          indexed
            ? collectionSearchText.collectionId
            : collectionContent.collectionId,
          collectionDocumentVersion.collectionId,
        ),
        eq(
          indexed ? collectionSearchText.digest : collectionContent.digest,
          collectionDocumentVersion.bodySha256,
        ),
      ),
    )
    .where(
      and(
        where,
        after === undefined
          ? undefined
          : sql`(${path}, ${collectionDocumentVersion.documentId}) > (${after.path}, ${after.documentId}::uuid)`,
      ),
    )
    .orderBy(asc(path), asc(collectionDocumentVersion.documentId))
    .limit(size)
    .as('page_rows');
  const win = sql`order by ${ordered.path} collate "C", ${ordered.documentId} rows between unbounded preceding and current row`;
  const counted = page
    .select({
      collectionId: ordered.collectionId,
      documentId: ordered.documentId,
      path: ordered.path,
      bodySha256: ordered.bodySha256,
      utf8Bytes: ordered.utf8Bytes,
      running: sql<number>`sum(${ordered.utf8Bytes}) over (${win})`.as(
        'running',
      ),
      ordinal: sql<number>`row_number() over (${win})`.as('ordinal'),
      nextBytes: sql<
        number | null
      >`lead(${ordered.utf8Bytes}) over (${win})`.as('next_bytes'),
    })
    .from(ordered)
    .as('page_running');
  return counted;
}

const keptRows = (counted: ReturnType<typeof pageWindow>, maxBytes: number) =>
  sql`(${counted.running} <= ${maxBytes}::bigint or ${counted.ordinal} = 1)`;
const pageOrder = (counted: ReturnType<typeof pageWindow>) =>
  [asc(sql`${counted.path} collate "C"`), asc(counted.documentId)] as const;
const byteCutOf = (counted: ReturnType<typeof pageWindow>, maxBytes: number) =>
  sql<boolean>`coalesce(${counted.running} + ${counted.nextBytes} > ${maxBytes}::bigint, false)`;

/** Indexed page: ids, path, text and size, all from `collection_search_text`. */
export function buildPageQuery(
  page: Tx,
  where: SQL | undefined,
  after: PageCursor | undefined,
  size: number,
  maxBytes: number,
) {
  const counted = pageWindow(page, where, after, size, maxBytes, 'indexed');
  return page
    .select({
      documentId: counted.documentId,
      path: counted.path,
      text: collectionSearchText.text,
      utf8Bytes: counted.utf8Bytes,
      byteCut: byteCutOf(counted, maxBytes),
    })
    .from(counted)
    .innerJoin(
      collectionSearchText,
      and(
        eq(collectionSearchText.collectionId, counted.collectionId),
        eq(collectionSearchText.digest, counted.bodySha256),
      ),
    )
    .where(keptRows(counted, maxBytes))
    .orderBy(...pageOrder(counted));
}

/** On-demand page: sizes from `collection_content.byte_length`, the body digest, no text. */
export function buildOnDemandPageQuery(
  page: Tx,
  where: SQL | undefined,
  after: PageCursor | undefined,
  size: number,
  maxBytes: number,
) {
  const counted = pageWindow(page, where, after, size, maxBytes, 'on-demand');
  return page
    .select({
      documentId: counted.documentId,
      path: counted.path,
      digest: counted.bodySha256,
      utf8Bytes: counted.utf8Bytes,
      byteCut: byteCutOf(counted, maxBytes),
    })
    .from(counted)
    .where(keptRows(counted, maxBytes))
    .orderBy(...pageOrder(counted));
}

/** Decoded text per batch on the on-demand path, so the deadline is checked between batches. */
const DECODE_BATCH_BYTES = 8 * 1024 * 1024;

/**
 * The time budget ran out while decoding on demand. It carries the statement-timeout code so
 * the page loop reports it on the existing `statement-timeout` channel: `statement_timeout`
 * bounds SQL only, and chain decoding runs in this process.
 */
class DecodeDeadlineError extends Error {
  readonly code = QUERY_CANCELED;
  constructor() {
    super('on-demand decode stopped by the grep time budget or an abort');
    this.name = 'DecodeDeadlineError';
  }
}

function pgFetcher(
  tx: Tx,
  where: SQL | undefined,
  source: PageSource,
  collectionId: string,
  deadlineAt?: number,
  signal?: AbortSignal,
): PageFetcher {
  // Each page statement runs under the time that remains (the transaction-wide value is only
  // the starting budget); an exhausted budget or an abort stops before the query.
  const budget = async (page: Tx): Promise<void> => {
    if (signal?.aborted === true) {
      throw new DecodeDeadlineError();
    }
    if (deadlineAt === undefined) {
      return;
    }
    const remaining = deadlineAt - performance.now();
    if (remaining <= 0) {
      throw new DecodeDeadlineError();
    }
    await page.execute(
      sql`select set_config('statement_timeout', ${String(Math.max(1, Math.floor(remaining)))}, true)`,
    );
  };
  // A savepoint per page: a statement timeout aborts only the page, so the enclosing
  // transaction stays usable and commits (the abort would otherwise surface as a rollback).
  if (source === 'indexed') {
    return async (after, size, maxBytes) =>
      tx.transaction(async (page) => {
        await budget(page);
        return buildPageQuery(page, where, after, size, maxBytes);
      });
  }
  return async (after, size, maxBytes) =>
    tx.transaction(async (page) => {
      await budget(page);
      const rows = await buildOnDemandPageQuery(
        page,
        where,
        after,
        size,
        maxBytes,
      );
      const texts = new Map<string, string>();
      for (const batch of decodeBatches(rows)) {
        if (
          (deadlineAt !== undefined && performance.now() > deadlineAt) ||
          signal?.aborted === true
        ) {
          throw new DecodeDeadlineError();
        }
        for (const [digest, text] of await readTexts(
          page,
          collectionId,
          batch,
        )) {
          texts.set(digest, text);
        }
      }
      return rows.map(({ digest, ...row }): CandidateRow => {
        const text = texts.get(digest);
        if (text === undefined) {
          throw new Error('document text is missing');
        }
        return { ...row, text };
      });
    });
}

/** Page digests in path order, grouped into batches of at most `DECODE_BATCH_BYTES` (at least one each). */
export function decodeBatches(
  rows: readonly { digest: string; utf8Bytes: number }[],
): string[][] {
  const batches: string[][] = [];
  let current: string[] = [];
  let bytes = 0;
  for (const row of rows) {
    if (current.length > 0 && bytes + row.utf8Bytes > DECODE_BATCH_BYTES) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(row.digest);
    bytes += row.utf8Bytes;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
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

/** Path shown to Mastra: relative to the search root; a file root yields its basename. */
export function relativeTo(scope: string, documentPath: string): string {
  if (scope === '') {
    return documentPath;
  }
  if (documentPath === scope) {
    return documentPath.slice(documentPath.lastIndexOf('/') + 1);
  }
  return documentPath.slice(scope.length + 1);
}

export interface ScanOptions {
  readonly regex: RegExp;
  readonly scope: string;
  readonly maxCountPerFile?: number | undefined;
  readonly maxTotalMatches?: number | undefined;
  readonly contextLines?: number | undefined;
  readonly maxScanBytes: number;
  readonly pageSize: number;
  readonly pageMaxBytes?: number;
  readonly matcher?: BodyMatcher;
  readonly deadlineAt?: number;
  readonly signal?: AbortSignal;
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
  const results: GrepEditionMatch[] = [];
  let scanned = 0;
  let remaining = scan.maxTotalMatches ?? Infinity;
  let after: PageCursor | undefined;
  if (remaining <= 0) {
    return { results, incomplete: undefined };
  }
  const match: BodyMatcher =
    scan.matcher ??
    (async (text, bounds) => extractLines(text, scan.regex, bounds));
  for (;;) {
    if (isAborted(scan.signal)) {
      return { results, incomplete: 'aborted' };
    }
    if (scan.deadlineAt !== undefined && performance.now() >= scan.deadlineAt) {
      return { results, incomplete: 'statement-timeout' };
    }
    let page: readonly CandidateRow[];
    try {
      page = await fetchPage(
        after,
        scan.pageSize,
        scan.pageMaxBytes ?? DEFAULT_PAGE_MAX_BYTES,
      );
    } catch (error) {
      if (isStatementTimeout(error)) {
        return {
          results,
          incomplete: isAborted(scan.signal) ? 'aborted' : 'statement-timeout',
        };
      }
      throw error;
    }
    for (const row of page) {
      if (scanned + row.utf8Bytes > scan.maxScanBytes) {
        return { results, incomplete: 'scan-bytes' };
      }
      scanned += row.utf8Bytes;
      let extracted: ExtractedLines;
      try {
        extracted = await match(row.text, {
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
          return {
            results,
            incomplete:
              error.reason === 'deadline' ? 'statement-timeout' : error.reason,
          };
        }
        throw error;
      }
      const { matches, truncatedBy } = extracted;
      if (matches.length > 0) {
        results.push({
          documentId: row.documentId,
          documentPath: row.path,
          path: relativeTo(scan.scope, row.path),
          matches,
        });
        remaining -= matches.length;
      }
      // The caller's own cap: done, and not incomplete.
      if (remaining <= 0 || truncatedBy === 'maxTotalMatches') {
        return { results, incomplete: undefined };
      }
    }
    const last = page[page.length - 1];
    if (
      (page.length < scan.pageSize && last?.byteCut !== true) ||
      last === undefined
    ) {
      return { results, incomplete: undefined };
    }
    after = { path: last.path, documentId: last.documentId };
  }
}

/**
 * Greps one exact edition. The caller must already hold the REPEATABLE READ transaction
 * in which `authorize(tx)` ran and the edition was verified to exist (one snapshot, so a
 * concurrent edit's prune can never hide an indexed text); any other isolation level is
 * refused. This function reads nothing outside the edition scope (and the optional `path`
 * under it). An indexed edition is narrowed and read from `collection_search_text`; any
 * other edition is decoded page by page with no narrowing.
 */
export async function grepEdition(
  tx: Tx,
  ref: EditionRef,
  options: GrepEditionOptions,
  fetcherFor: (
    tx: Tx,
    where: SQL | undefined,
    source: PageSource,
    collectionId: string,
    deadlineAt?: number,
    signal?: AbortSignal,
  ) => PageFetcher = pgFetcher,
): Promise<GrepEditionResult> {
  const startedAt = performance.now();
  if (options.pattern.length > MAX_GREP_PATTERN_LENGTH) {
    throw new UnsupportedGrepPatternError(
      options.pattern,
      `pattern longer than ${MAX_GREP_PATTERN_LENGTH} characters`,
    );
  }
  const predicate = toCandidateSql(options.pattern, options.caseSensitive);
  const scope = options.path;
  const masked = normalizeMaskedIds(options.maskedDocumentIds);
  if (!masked.ok) {
    throw new GrepMaskError(masked.reason, scope);
  }

  const { rows } = await tx.execute<{ level: string }>(
    sql`select current_setting('transaction_isolation') as level`,
  );
  if (rows[0]?.level !== 'repeatable read') {
    throw new Error(
      `grepEdition requires a REPEATABLE READ transaction, found ${rows[0]?.level ?? 'unknown'}`,
    );
  }
  const source: PageSource = (await isIndexedEdition(tx, ref))
    ? 'indexed'
    : 'on-demand';
  const narrowing =
    source === 'indexed' &&
    isPgNarrowable(options.pattern, options.caseSensitive)
      ? predicate
      : undefined;
  const where = buildCandidateWhere(ref, scope, masked.ids, narrowing);
  const limits = options.limits;
  if (limits !== undefined) {
    await tx.execute(
      sql`select set_config('statement_timeout', ${String(Math.max(1, Math.floor(limits.statementTimeoutMs)))}, true)`,
    );
  }
  const deadlineAt =
    options.deadlineAt ??
    (limits === undefined ? undefined : startedAt + limits.statementTimeoutMs);
  return scanPages(
    fetcherFor(tx, where, source, ref.collectionId, deadlineAt, options.signal),
    {
      regex: predicate.regex,
      scope,
      maxCountPerFile: options.maxCountPerFile,
      maxTotalMatches: options.maxTotalMatches,
      contextLines: options.contextLines,
      maxScanBytes: limits?.maxScanBytes ?? DEFAULT_MAX_SCAN_BYTES,
      pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
      pageMaxBytes: options.pageMaxBytes ?? DEFAULT_PAGE_MAX_BYTES,
      ...(options.matcher === undefined ? {} : { matcher: options.matcher }),
      ...(deadlineAt === undefined ? {} : { deadlineAt }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    },
  );
}
