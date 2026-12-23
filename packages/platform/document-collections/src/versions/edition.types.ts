import type { Tx } from '@offscreen/db';
import type { NotAvailable } from '../operations/operation.types.js';

/** The exact immutable pair every ordinary read selects. */
export interface EditionRef {
  readonly collectionId: string;
  readonly edition: number;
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

/** A consumer's listing also names each text by its digest (DC-47). */
export interface ExactDocument extends DocumentSummary {
  readonly digest: string;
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
  | { readonly kind: 'invalid-range' }
  | NotAvailable;
