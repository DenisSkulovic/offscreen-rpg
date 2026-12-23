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
  text_id: string;
  byte_length: number;
}
