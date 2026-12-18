import {
  FilesystemError,
  UnsupportedGrepPatternError,
} from '@mastra/core/workspace';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { editionExists, type EditionRef } from '../editions/read.js';
import { isPgNarrowable, toCandidateSql } from './dialect.js';
import { pgFetcher } from './grep-fetch.js';
import { buildCandidateWhere } from './grep-pages.js';
import {
  scanPages,
  type BodyMatcher,
  type GrepEditionResult,
  type ScanOptions,
} from './grep-scan.js';
import { normalizeMaskedIds } from './mask.js';
import { NOT_AVAILABLE, type NotAvailable } from '../operations.js';
import { isIndexedEdition } from './search.js';

/** The longest accepted pattern (the dialect bound). */
const MAX_GREP_PATTERN_LENGTH = 1000;
/**
 * UTF-8 bytes of candidate bodies one grep examines (STOR-INV-1 §7.1; DC-90 in REQUIREMENTS.md).
 * Export it if a caller must size a request against the same limit.
 */
const MAX_SCAN_BYTES = 64 * 1024 * 1024;
/** Large pages in rows (one statement execution per page), bounded in bytes below. */
const DEFAULT_PAGE_SIZE = 500;
/** UTF-8 bytes of bodies one page may carry (at least its first row, whatever its size). */
const DEFAULT_PAGE_MAX_BYTES = 32 * 1024 * 1024;

export interface GrepEditionOptions {
  readonly pattern: string;
  /** Logical path of the file or directory root ('' = whole edition). */
  readonly path: string;
  readonly caseSensitive: boolean;
  readonly maxCountPerFile?: number | undefined;
  readonly maxTotalMatches?: number | undefined;
  readonly contextLines?: number | undefined;
  /** Documents excluded before ranking, limits and counting (Story Play overlay). */
  readonly maskedDocumentIds?: ReadonlySet<string>;
  /** UTF-8 bytes of bodies to examine; at most, and by default, `MAX_SCAN_BYTES`. */
  readonly maxScanBytes?: number;
  readonly pageSize?: number;
  readonly pageMaxBytes?: number;
  /** Absolute `performance.now()` end of the whole operation: each page runs under the remaining time. */
  readonly deadlineAt: number;
  /** Abort ends the scan as `aborted` (a canceled in-flight query is reported the same way). */
  readonly signal?: AbortSignal;
  /**
   * The operation's bounded worker matcher (`boundedMatch` with the pattern's source and
   * `g`, or `gi` when case-insensitive). No body is matched on the calling thread.
   */
  readonly matcher: BodyMatcher;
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

/** Refuses anything but a REPEATABLE READ snapshot; false when the edition does not exist. */
async function requireSnapshot(tx: Tx, ref: EditionRef): Promise<boolean> {
  const { rows } = await tx.execute<{ level: string }>(
    sql`select current_setting('transaction_isolation') as level`,
  );
  if (rows[0]?.level !== 'repeatable read') {
    throw new Error(
      `grepEdition requires a REPEATABLE READ transaction, found ${rows[0]?.level ?? 'unknown'}`,
    );
  }
  return editionExists(tx, ref);
}

const scanOptionsOf = (options: GrepEditionOptions): ScanOptions => ({
  maxCountPerFile: options.maxCountPerFile,
  maxTotalMatches: options.maxTotalMatches,
  contextLines: options.contextLines,
  maxScanBytes: Math.min(
    options.maxScanBytes ?? MAX_SCAN_BYTES,
    MAX_SCAN_BYTES,
  ),
  pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
  pageMaxBytes: options.pageMaxBytes ?? DEFAULT_PAGE_MAX_BYTES,
  matcher: options.matcher,
  deadlineAt: options.deadlineAt,
  signal: options.signal,
});

/**
 * Greps one exact edition. The caller holds the REPEATABLE READ transaction in which it
 * authorized the read (one snapshot, so a concurrent edit's prune can never hide an indexed
 * text); any other isolation level is refused. An edition that does not exist is
 * `not-available` (DC-57), as in search.
 * This function reads nothing outside the edition scope (and the optional `path` under it).
 * An indexed edition is narrowed and read from `collection_search_text`; any other edition
 * is decoded page by page with no narrowing.
 */
export async function grepEdition(
  tx: Tx,
  ref: EditionRef,
  options: GrepEditionOptions,
  fetcherFor: typeof pgFetcher = pgFetcher,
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
  if (!(await requireSnapshot(tx, ref))) {
    return NOT_AVAILABLE;
  }
  const source = (await isIndexedEdition(tx, ref)) ? 'indexed' : 'on-demand';
  const narrowing =
    source === 'indexed' &&
    isPgNarrowable(options.pattern, options.caseSensitive)
      ? predicate
      : undefined;
  const fetchPage = fetcherFor(tx, {
    where: buildCandidateWhere(ref, options.path, masked.ids, narrowing),
    source,
    collectionId: ref.collectionId,
    deadlineAt: options.deadlineAt,
    signal: options.signal,
  });
  return scanPages(fetchPage, scanOptionsOf(options));
}
