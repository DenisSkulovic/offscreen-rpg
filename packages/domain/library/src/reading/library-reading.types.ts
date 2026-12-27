import type { DocumentCollectionServices } from '@offscreen/document-collections';

/** What Document Collections reads of an edition. */
export type LibraryReading = Pick<
  DocumentCollectionServices['reading'],
  | 'readDocumentAt'
  | 'listDocumentsAt'
  | 'listDocumentsByPathAt'
  | 'readDocumentHistory'
  | 'readEditionChanges'
>;

/** A live document of an edition. */
export interface LiveDocument {
  readonly documentId: string;
  readonly versionId: string;
  /** The digest of its text. */
  readonly digest: string;
}

/** A page of the documents of an edition, by path; `next` is the cursor of the page after it. */
export type LibraryDocumentPage =
  | {
      readonly kind: 'ok';
      readonly documents: readonly {
        readonly documentId: string;
        readonly path: string;
        readonly versionId: string;
      }[];
      readonly next?: string;
    }
  | { readonly kind: 'invalid_cursor' | 'not_available' };

/** A document at one of its versions. */
export interface LibraryDocumentText {
  readonly documentId: string;
  readonly path: string;
  readonly versionId: string;
  readonly text: string;
}

/** What one edition did to a document: ids and paths only, never a text. */
export interface PublishedChange {
  readonly documentId: string;
  readonly kind: 'added' | 'removed' | 'replaced';
  readonly before: string | null;
  readonly after: string | null;
}

export interface PublishedChanges {
  readonly items: PublishedChange[];
  readonly next?: string;
}
