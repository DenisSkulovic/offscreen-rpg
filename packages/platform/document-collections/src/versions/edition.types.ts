import type { Tx } from '@offscreen/db';
import type { NotAvailable } from '../operations/operation.types.js';

/** The exact immutable pair every ordinary read selects. */
export interface EditionRef {
  readonly collectionId: string;
  readonly edition: number;
}

/** The newest edition of a collection. */
export interface CurrentEdition {
  readonly edition: number;
  readonly title: string;
  readonly createdAt: string;
}

/**
 * Exact reads for trusted composition (archive, writer): run in the caller's transaction
 * after its own `authorize(tx)`, mode-agnostic (managed roots allowed), never falling back
 * to the latest edition. A missing or corrupt body throws `CorruptContentError`.
 */
export type ExactAuthorize = (tx: Tx) => Promise<void>;

export interface TextRange {
  readonly start: number;
  readonly end?: number;
}

export interface DocumentSummary {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
  readonly title: string;
  readonly mediaType: string;
  readonly labels: readonly string[];
  readonly utf8Bytes: number;
}

/** A consumer's listing also names each text by its digest (DC-135). */
export interface ExactDocument extends DocumentSummary {
  readonly digest: string;
}

/** One document live at an edition, with the stored text of its body. */
export interface LiveDocument extends DocumentSummary {
  readonly textId: string;
}

export interface VersionMetadata {
  readonly documentId: string;
  readonly versionId: string;
  readonly title: string;
  readonly labels: readonly string[];
}

/** One retained version of a document and the editions it was live at. */
export interface RetainedVersion {
  readonly documentId: string;
  readonly versionId: string;
  readonly fromEdition: number;
  readonly toEdition: number | null;
  readonly path: string;
  readonly title: string;
}

/** What one edition changed about one document; a side is absent when it had no version there. */
export interface ChangedDocument {
  readonly documentId: string;
  readonly beforeVersionId: string | null;
  readonly beforePath: string | null;
  readonly afterVersionId: string | null;
  readonly afterPath: string | null;
}

/** A path of an edition as a file: its size and when the edition that brought it was made. */
export interface FileRow {
  readonly path: string;
  readonly utf8Bytes: number;
  readonly modifiedAt: string;
}

export interface FileBody {
  readonly documentId: string;
  readonly textId: string;
  readonly utf8Bytes: number;
  readonly modifiedAt: string;
}

export interface DocumentPage<Listed = DocumentSummary> {
  readonly kind: 'ok';
  readonly documents: readonly Listed[];
  readonly nextAfterPath?: string;
}

/** One document to read at an edition; `versionId` pins the version. */
export interface DocumentSelection {
  readonly documentId: string;
  readonly versionId?: string | undefined;
  readonly range?: TextRange | undefined;
}

export type DocumentRead =
  | (DocumentSummary & {
      readonly kind: 'ok';
      readonly text: string;
      readonly utf16Length: number;
    })
  | { readonly kind: 'invalid_range' }
  | NotAvailable;
