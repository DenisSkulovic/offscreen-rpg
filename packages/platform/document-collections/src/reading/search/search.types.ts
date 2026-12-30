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

/** A query read as `readQuery` reads it. */
export type QueryReading =
  { readonly kind: 'ok'; readonly words: readonly string[] } | InvalidQuery;

/** A line of a text that holds words of a query; offsets are UTF-16 units of the whole text. */
export interface MatchedLine {
  /** 0-based. */
  readonly index: number;
  readonly start: number;
  /** How many of the query's different words the line holds. */
  readonly held: number;
  /** Where the first of them stands. */
  readonly wordStart: number;
}

export interface TextMatch {
  /** How many of the query's different words the text holds. */
  readonly held: number;
  /** The first line that holds the most; null where none holds a word. */
  readonly line: MatchedLine | null;
}

export interface SearchItem {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
  /** 1-based line of the best match; null where no line holds a word, and in metadata mode. */
  readonly line: number | null;
  /** That line, or the first one with words of the best chunk; absent for metadata mode (DC-114). */
  readonly excerpt?: string;
  /** Content-mode rank score; absent for metadata mode. Lets a consumer merge texts of its own before `limit`. */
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
  /** 1-based line of the best match, as the indexed search gives it. */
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
  'empty' | 'too_long' | 'nul' | 'no_words' | 'too_many_words';
