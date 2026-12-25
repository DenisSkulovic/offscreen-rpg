import type { NotAvailable } from '../operations/operation.types.js';

/** The caller's own collections, or those shared with them. */
export type CatalogueScope = 'mine' | 'shared';

export type ListCollectionsScope = CatalogueScope | 'public';

export interface ListCollectionItem {
  readonly collectionId: string;
  readonly edition: number;
  readonly title: string;
  readonly summary?: string;
}

export type ListCollectionsResult =
  | {
      readonly kind: 'ok';
      readonly items: readonly ListCollectionItem[];
      readonly nextCursor?: string;
    }
  | NotAvailable
  | { readonly kind: 'invalid_cursor' }
  | { readonly kind: 'invalid_query'; readonly reason: 'too_long' | 'nul' };

export interface ListCollectionsOptions {
  readonly scope: ListCollectionsScope;
  readonly q?: string | undefined;
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
}

/** The keyset position of one catalogue page. */
export interface CursorKey {
  readonly title: string;
  readonly collectionId: string;
}
