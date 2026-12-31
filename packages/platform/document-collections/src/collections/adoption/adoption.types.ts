/** The exact immutable source a consumer may persist (scoped FK to `collection_edition`). */
export interface AdoptableEdition {
  readonly collectionId: string;
  readonly edition: number;
}

/** What an admission returns: the pin to persist and that edition's title. */
export interface Adopted {
  readonly kind: 'ok';
  readonly pin: AdoptableEdition;
  readonly title: string;
}

/** A body of an edition that search text does not cover yet. */
export interface UnindexedText extends Record<string, unknown> {
  readonly text_id: string;
  readonly byte_length: number;
}

/**
 * What a call that gave adoptions back left behind; `in_use` when another package still refers to
 * something that would have gone, and nothing was given back.
 */
export type GivenBack =
  | { readonly kind: 'given_back'; readonly more: boolean }
  | { readonly kind: 'in_use' };
