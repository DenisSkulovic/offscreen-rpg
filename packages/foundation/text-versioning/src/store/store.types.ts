import type { PgInsertValue } from 'drizzle-orm/pg-core';
import type { DeltaBase, ContentEncoding, Frame } from '../index.js';
import type { storedText } from './stored-text.table.js';

/** A target plus up to 32 bases, the deepest chain the policy has ever allowed. */
export const MAX_CHAIN_ROWS = 33;

/** A text encoded before the transaction, so no codec work runs under a lock. */
export interface PreparedText {
  readonly text: string;
  readonly digest: string;
  readonly byteLength: number;
  /** The earlier stored text this one is a delta against, with its delta frame. */
  readonly base?: {
    readonly id: string;
    readonly digest: string;
    readonly delta: Frame;
  };
  /** The full frame, prepared when there is no delta or it is not clearly small. */
  readonly full?: Frame;
}

/** What a stored text id holds; an empty text is `present` with `text` ''. */
export interface ReadText {
  readonly id: string;
  readonly state: 'present' | 'erased' | 'missing' | 'corrupt';
  readonly text?: string;
}

export interface PutResult {
  /** The scope is erased: every text was stored already erased and is not a live result. */
  readonly erased: boolean;
  /** The new ids, in input order. */
  readonly ids: string[];
}

export type NewStoredText = PgInsertValue<typeof storedText> & {
  readonly id: string;
};

/** A live text of the scope that a delta may name as its base. */
export type StoredBase = DeltaBase & { readonly digest: string };

export interface StoredBaseRow extends Record<string, unknown> {
  readonly id: string;
  readonly digest: string;
  readonly depth: number;
  readonly chain_bytes: number;
  readonly live_dependents: string | number;
}

export interface ChainRow extends Record<string, unknown> {
  readonly target: string;
  readonly id: string;
  readonly digest: string;
  readonly base_id: string | null;
  readonly encoding: ContentEncoding;
  readonly payload: Buffer | null;
  readonly erased_at: string | null;
}
