import type { DocumentCollectionServices } from '@offscreen/document-collections';
import type { ContentState } from '../story/stored-text.rules.js';
import type { BriefedToolContext } from '../tools/story-tool.types.js';

/** What Document Collections reads of an edition. */
export type LibraryReading = Pick<
  DocumentCollectionServices['reading'],
  | 'readDocumentAt'
  | 'listDocumentsAt'
  | 'listDocumentsByPathAt'
  | 'readDocumentHistory'
  | 'readEditionChanges'
>;

export type LibrarySearch = Pick<
  DocumentCollectionServices['search'],
  'searchDocumentsAt'
>;

/** The Libraries one turn reads: the story's own at the step's base, and the capture's references. */
export type LibraryScope = Pick<BriefedToolContext, 'own' | 'references'>;

export interface LibraryEntry {
  readonly documentId: string;
  readonly path: string;
  readonly versionId: string;
  readonly atHand: boolean;
}

export interface LibraryDocument {
  readonly documentId: string;
  readonly path: string;
  readonly versionId: string;
  readonly text: string;
  readonly content: ContentState;
}

/** A version of a document and the first passage published with it. */
export interface LibraryVersion {
  readonly versionId: string;
  readonly passage: number;
}

/** A live document of an edition. */
export interface LiveDocument {
  readonly documentId: string;
  readonly versionId: string;
  /** The digest of its text. */
  readonly digest: string;
}

export interface PublishedChange {
  readonly documentId: string;
  readonly kind: 'added' | 'removed' | 'replaced';
  /** The path before and after the change; null on the side where the document does not exist. */
  readonly before: string | null;
  readonly after: string | null;
}

export interface PublishedChanges {
  readonly items: readonly PublishedChange[];
  readonly next?: string;
}

/** A passage of a story whose Library a participant reads. */
export interface PassageAt {
  readonly storyId: string;
  readonly passage: number;
}

/** A passage's Library: its id, the edition the passage was published with and its documents at hand. */
export interface PassageLibrary {
  readonly libraryId: string;
  readonly edition: number;
  readonly atHand: readonly string[];
}
