import type {
  DocumentCollectionServices,
  pathViolation,
} from '@offscreen/document-collections';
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

/** SP-330: the spoiler-sensitive documents a Library may ever have held (DC-100's mask bound). */
export const SPOILER_DOCUMENT_LIMIT = 5000;

/** What somebody asks of a Library: documents to publish, by path and text, and paths to remove. */
export interface LibraryChanges {
  readonly publish: readonly {
    readonly path: string;
    /** None when the caller has no text for the path; no edition is made of such changes. */
    readonly text: string | undefined;
    readonly spoiler: boolean;
  }[];
  readonly remove: readonly string[];
}

/**
 * One thing wrong with changes as they are named, by the caller's list and index; `expected` is
 * the list of paths the caller expects the Library to hold afterwards.
 */
export type ChangeProblem =
  | {
      readonly code: 'invalid_path';
      readonly field: 'publish' | 'remove' | 'expected';
      readonly index: number;
      readonly path: string;
      readonly violation: NonNullable<ReturnType<typeof pathViolation>>;
    }
  | {
      readonly code:
        | 'published_twice'
        | 'removed_twice'
        | 'also_published'
        | 'nothing_to_remove'
        | 'expected_absent';
      readonly index: number;
      readonly path: string;
    }
  | {
      readonly code: 'folder_collision';
      readonly path: string;
      readonly other: string;
    }
  | {
      readonly code: 'copy';
      readonly index: number;
      readonly path: string;
      /** The document that holds the same text and stays. */
      readonly holder: string;
    };

/** One refusal of Document Collections' own rules on the edition the changes make. */
export type EditionProblem =
  | {
      readonly code: 'refused_change';
      /** The index of the published entry. */
      readonly index: number;
      readonly part: 'title' | 'body' | 'path';
      readonly reason?: 'nul' | 'ill_formed' | 'too_large';
      /** What Document Collections says beyond the reason. */
      readonly detail: string;
    }
  | { readonly code: 'refused_edition'; readonly issue: string };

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
