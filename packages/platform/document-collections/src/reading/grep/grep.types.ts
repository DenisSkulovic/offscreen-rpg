import type { SQL } from 'drizzle-orm';
import type { GrepLineMatch } from '../../lines/lines.rules.js';
import type { BoundedMatcher } from './bounded-matcher.state.js';

/** Why matching stopped before every body was examined. */
export type BoundedMatchStop = 'deadline' | 'aborted' | 'resource';

/** Why a scan stopped before the whole scope was examined. */
export type IncompleteReason =
  'scan_bytes' | 'statement_timeout' | 'aborted' | 'resource';

/** The worker matcher of one grep operation, shared by every scan of that operation. */
export type BodyMatcher = Pick<BoundedMatcher, 'matchBody'>;

/** One matching document, identified by the row that was read. */
export interface GrepEditionMatch {
  readonly documentId: string;
  readonly versionId: string;
  /** Logical path in the edition. */
  readonly path: string;
  readonly matches: readonly GrepLineMatch[];
}

export interface GrepEditionResult {
  readonly kind: 'ok';
  readonly results: readonly GrepEditionMatch[];
  /** Set when a scan bound stopped the search. A caller-requested match cap is NOT incomplete. */
  readonly incomplete: IncompleteReason | undefined;
}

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

/** Where a page's text comes from: the search projection, or decoded from stored texts. */
export type PageSource = 'indexed' | 'on-demand';

export interface CandidateRow {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
  readonly text: string;
  readonly utf8Bytes: number;
  /** Set on a page's last row when the page byte cap (not the row limit) dropped later rows. */
  readonly byteCut?: boolean;
}

/** A page row before its text is known: the size and the stored text of its body. */
export interface StoredPageRow {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
  readonly textId: string;
  readonly utf8Bytes: number;
  readonly byteCut: boolean;
}

/** A page row with the search text of its body and the digest that text must have. */
export interface IndexedPageRow extends StoredPageRow {
  readonly digest: string;
  readonly text: string;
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

/** One page request: the candidate scope, the keyset position and the row and byte caps. */
export interface PageQuery {
  readonly where: SQL | undefined;
  readonly after: PageCursor | undefined;
  readonly size: number;
  readonly maxBytes: number;
}

/** What a page fetcher reads: the candidate scope of one edition and the operation budget. */
export interface PageScope {
  readonly where: SQL | undefined;
  readonly source: PageSource;
  readonly collectionId: string;
  readonly deadlineAt: number;
  readonly signal: AbortSignal | undefined;
}
