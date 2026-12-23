import type { Actor, NotAvailable } from '../operations/operation.types.js';
import type { DocumentSummary, EditionRef } from './edition.types.js';
import type { OrdinaryDocumentService } from './ordinary-document.service.js';
import { decodePathCursor, encodePathCursor } from './path-cursor.rules.js';
import { windowUtf16 } from './range.rules.js';

export interface PreviewPageInput {
  readonly ref: EditionRef;
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
}

export interface PreviewDocumentInput {
  readonly ref: EditionRef;
  readonly documentId: string;
  readonly versionId?: string | undefined;
  readonly start?: number | undefined;
  readonly end?: number | undefined;
}

/** What a member sees of an edition before using it: bounded pages and ranges. */
export class PreviewService {
  constructor(
    private readonly documents: Pick<
      OrdinaryDocumentService,
      'listDocuments' | 'readDocument'
    >,
  ) {}

  /** A metadata page of one exact ordinary edition, with an opaque cursor. */
  async previewDocuments(
    actor: Actor,
    { ref, cursor, limit }: PreviewPageInput,
  ): Promise<
    | {
        readonly kind: 'ok';
        readonly collectionId: string;
        readonly edition: number;
        readonly items: readonly DocumentSummary[];
        readonly nextCursor?: string;
      }
    | { readonly kind: 'invalid-cursor' }
    | NotAvailable
  > {
    const view = [ref.collectionId, ref.edition];
    const afterPath =
      cursor === undefined ? undefined : decodePathCursor(view, cursor);
    if (cursor !== undefined && afterPath === undefined) {
      return { kind: 'invalid-cursor' };
    }
    const page = await this.documents.listDocuments(actor, {
      ref,
      afterPath,
      limit,
    });
    if (page.kind !== 'ok') {
      return page;
    }
    return {
      kind: 'ok',
      ...ref,
      items: page.documents,
      ...(page.nextAfterPath === undefined
        ? {}
        : { nextCursor: encodePathCursor(view, page.nextAfterPath) }),
    };
  }

  /** A bounded range of one document at an exact ordinary edition. */
  async previewDocument(actor: Actor, input: PreviewDocumentInput) {
    const { ref, documentId, versionId } = input;
    const read = await this.documents.readDocument(actor, {
      ref,
      documentId,
      versionId,
    });
    if (read.kind !== 'ok') {
      return read;
    }
    const window = windowUtf16(read.text, input.start, input.end);
    if (window.kind !== 'ok') {
      return window;
    }
    return {
      ...window,
      ...ref,
      documentId: read.documentId,
      versionId: read.versionId,
      path: read.path,
    };
  }
}
