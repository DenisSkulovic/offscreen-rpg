import type { BodyMatcher, ScanOptions } from './grep.types.js';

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
 * UTF-8 bytes of candidate bodies one grep examines (DC-90).
 * Export it if a caller must size a request against the same limit.
 */
const MAX_SCAN_BYTES = 64 * 1024 * 1024;

/** Large pages in rows (one statement execution per page), bounded in bytes below. */
const DEFAULT_PAGE_SIZE = 500;

/** UTF-8 bytes of bodies one page may carry (at least its first row, whatever its size). */
const DEFAULT_PAGE_MAX_BYTES = 32 * 1024 * 1024;

/** The scan's bounds: the caller's, within the package's own limits and page sizes. */
export function toScanOptions(options: GrepEditionOptions): ScanOptions {
  return {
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
  };
}
