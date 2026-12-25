import type { NotAvailable } from '../../operations/operation.types.js';
import type { Tx } from '@offscreen/db';

export type SearchMode = 'content' | 'metadata';

export interface InvalidQuery {
  readonly kind: 'invalid_query';
  readonly reason: InvalidQueryReason;
}

export interface InvalidCursor {
  readonly kind: 'invalid_cursor';
}

export interface SearchItem {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
  /** 1-based line of the first positive term in the best chunk; null for a document lead. */
  readonly line: number | null;
  /** That line, or the first one with words of the best chunk; absent for metadata mode (DC-157). */
  readonly excerpt?: string;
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
  readonly excerpt: string;
}

export type RankWorkingResult =
  | { readonly kind: 'ok'; readonly ranked: readonly RankedWorkingBody[] }
  | InvalidQuery
  | {
      readonly kind: 'invalid_bodies';
      readonly reason:
        | 'too_many'
        | 'too_large'
        | 'total_too_large'
        | 'duplicate_id'
        | 'ill_formed'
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
  readonly document_id: string;
  readonly version_id: string;
  readonly path: string;
  readonly score: string;
  readonly chunk_text: string | null;
  readonly lines_before: string | number | null;
  readonly verified: boolean;
}

export interface MetadataRow extends Record<string, unknown> {
  readonly document_id: string;
  readonly version_id: string;
  readonly path: string;
}

export interface OnDemandRow extends MetadataRow {
  readonly text_id: string;
  readonly byte_length: number | string;
}

type InvalidQueryReason =
  | 'empty'
  | 'too_long'
  | 'nul'
  | 'no_positive_terms'
  | 'too_many_masked'
  | 'invalid_masked_id';
