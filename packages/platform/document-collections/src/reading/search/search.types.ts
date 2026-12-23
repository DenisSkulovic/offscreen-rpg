import type { NotAvailable } from '../../operations/operation.types.js';
import type { Tx } from '@offscreen/db';

export type SearchMode = 'content' | 'metadata';

type InvalidQueryReason =
  | 'empty'
  | 'too-long'
  | 'nul'
  | 'no-positive-terms'
  | 'too-many-masked'
  | 'invalid-masked-id';

export interface InvalidQuery {
  readonly kind: 'invalid-query';
  readonly reason: InvalidQueryReason;
}
export interface InvalidCursor {
  readonly kind: 'invalid-cursor';
}

export interface SearchItem {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
  /** 1-based line of the first positive term in the best chunk; null for a document lead. */
  readonly line: number | null;
  /** Content-mode rank score; absent for metadata mode. Lets Story Play merge working text before `limit`. */
  readonly score?: number;
}

export type SearchResult =
  | {
      readonly kind: 'ok';
      readonly items: readonly SearchItem[];
      readonly nextCursor?: string;
      /**
       * Set when the statement timeout, the wall-clock deadline or the on-demand body bound
       * (500 bodies, 64 MiB) stopped the search; never a silent miss.
       */
      readonly incomplete?: true;
    }
  | NotAvailable
  | InvalidQuery
  | InvalidCursor;

/** What to search for; authority is the caller's (`SearchInput.authorize` or its own transaction). */
export interface SearchRequest {
  readonly query: string;
  readonly mode: SearchMode;
  readonly limit: number;
  readonly cursor?: string | undefined;
  /** Documents excluded before ranking, limits and exposure (Story Play overlay). */
  readonly maskedDocumentIds?: ReadonlySet<string> | undefined;
  readonly statementTimeoutMs?: number | undefined;
}

export interface SearchInput extends SearchRequest {
  /**
   * Runs first in the search's own repeatable-read transaction; a throw refuses the read.
   * It may take only `FOR SHARE` or `FOR KEY SHARE` row locks, never `lockRoot` or
   * `FOR UPDATE`: the transaction is retried once on a serialization failure.
   */
  readonly authorize: (tx: Tx) => Promise<void>;
}

/** The keyset position of one hit. */
export interface CursorKey {
  /** `float4` score as PostgreSQL printed it; present exactly in content mode. */
  readonly score?: string;
  readonly path: string;
  readonly documentId: string;
}

/** The hits of one page fetched with one beyond the limit, and their keyset positions. */
export interface FoundHits {
  readonly items: readonly SearchItem[];
  readonly keys: readonly CursorKey[];
  readonly incomplete: boolean;
}

export interface WorkingBody {
  readonly id: string;
  readonly text: string;
}
export interface RankedWorkingBody {
  readonly id: string;
  readonly score: number;
  /** 1-based line of the first positive term in the best chunk, as the indexed search gives it. */
  readonly line: number | null;
}
export type RankWorkingResult =
  | { readonly kind: 'ok'; readonly ranked: readonly RankedWorkingBody[] }
  | InvalidQuery
  | {
      readonly kind: 'invalid-bodies';
      readonly reason:
        | 'too-many'
        | 'too-large'
        | 'total-too-large'
        | 'duplicate-id'
        | 'ill-formed'
        | 'nul';
    };

/** One chunk of one working body. */
export interface WorkingChunkRow {
  readonly id: string;
  readonly ord: number;
  readonly chunk: string;
}

/** The rows of the search statements. */
export interface ContentRow extends Record<string, unknown> {
  document_id: string;
  version_id: string;
  path: string;
  score: string;
  chunk_text: string | null;
  lines_before: string | number | null;
  verified: boolean;
}

export interface MetadataRow extends Record<string, unknown> {
  document_id: string;
  version_id: string;
  path: string;
}

export interface OnDemandRow extends MetadataRow {
  text_id: string;
  byte_length: number | string;
}
