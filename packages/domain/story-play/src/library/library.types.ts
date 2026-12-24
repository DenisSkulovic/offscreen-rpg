import type { DocumentCollectionServices } from '@offscreen/document-collections';
import type {
  LibraryDocument,
  LibraryHistory,
  LibraryPage,
  PublishedChangesPage,
} from '../schemas/reads.schema.js';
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

export type LibraryEntry = LibraryPage['items'][number];

export type { LibraryDocument };

/** A version of a document and the first passage published with it. */
export type LibraryVersion = LibraryHistory[number];

/** A live document of an edition. */
export interface LiveDocument {
  readonly documentId: string;
  readonly versionId: string;
  /** The digest of its text. */
  readonly digest: string;
}

export type PublishedChanges = PublishedChangesPage;
export type PublishedChange = PublishedChanges['items'][number];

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
