import type { EditionRef } from '@offscreen/document-collections';
import type {
  LibraryDocument,
  LibraryHistory,
  LibraryPage,
} from '../schemas/reads.schema.js';

export type LibraryEntry = LibraryPage['items'][number];

export type { LibraryDocument };

/** A version of a document and the first passage published with it. */
export type LibraryVersion = LibraryHistory[number];

/** A passage of a story whose Library a participant reads. */
export interface PassageAt {
  readonly storyId: string;
  readonly passage: number;
}

/** A passage's Library: at the edition the passage was published with, and its documents at hand. */
export interface PassageLibrary {
  readonly ref: EditionRef;
  readonly atHand: readonly string[];
}
