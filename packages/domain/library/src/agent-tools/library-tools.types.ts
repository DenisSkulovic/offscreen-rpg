import type { LocalToolBinding } from '@offscreen/agents/composition';
import type { Tx } from '@offscreen/db';
import type {
  DocumentCollectionServices,
  EditionRef,
} from '@offscreen/document-collections';

/** The Libraries the tools read: one of their own and references, each at one edition. */
export interface LibraryToolScope {
  readonly own: EditionRef;
  readonly references: readonly (EditionRef & { readonly alias: string })[];
}

/** Runs the reads of one call in a transaction that sees one state (LIB-19). */
export interface LibrarySnapshot {
  inSnapshot<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
}

/** One tool of the Library, bound to a scope. */
export interface LibraryTool {
  bind(scope: LibraryToolScope): Promise<LocalToolBinding[]>;
}

/** What Document Collections lists for the tools. */
export type LibraryDocumentReading = Pick<
  DocumentCollectionServices['reading'],
  'listDocumentsByPathAt'
>;

/** What Document Collections searches for the tools. */
export type LibrarySearch = Pick<
  DocumentCollectionServices['search'],
  'searchDocumentsAt'
>;

/** The last edition a read may name: the one after it is still a number the database takes. */
export const MAX_NAMED_EDITION = 999_999_999;

/** LIB-28: the most input of one call. */
export const CALL_INPUT_BYTES = 16 * 1024;

/** LIB-45: the most of an answer of a list, a search or a history, as JSON. */
export const ANSWER_BYTES = 32 * 1024;

/** LIB-27: the most of a document one read gives, in UTF-16 code units. */
export const READ_PAGE_UNITS = 10_000;
