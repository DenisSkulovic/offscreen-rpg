import type { Tx } from '@offscreen/db';
import type {
  DocumentFilter,
  EditionDocumentRepository,
} from './edition-document.repository.js';
import type {
  DocumentPage,
  EditionRef,
  ExactDocument,
} from './edition.types.js';
import { clampLimit, splitPage } from './page.rules.js';

/** One keyset page over an edition's documents, ordered by path (C collation). */
export class DocumentListingService {
  constructor(
    private readonly documents: Pick<EditionDocumentRepository, 'listPage'>,
  ) {}

  async listPage(
    tx: Tx,
    ref: EditionRef,
    filter: DocumentFilter,
    limit: number | undefined,
  ): Promise<DocumentPage<ExactDocument>> {
    const size = clampLimit(limit);
    const rows = await this.documents.listPage(tx, ref, filter, size + 1);
    const { page, continueAfter } = splitPage(rows, size);
    return {
      kind: 'ok',
      documents: page,
      ...(continueAfter === undefined
        ? {}
        : { nextAfterPath: continueAfter.path }),
    };
  }
}
