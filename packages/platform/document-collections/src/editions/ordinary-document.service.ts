import {
  NOT_AVAILABLE,
  type Actor,
  type NotAvailable,
} from '../operations/operation.types.js';
import { withoutDigests } from './document-listing.mapper.js';
import type { DocumentListingService } from './document-listing.service.js';
import type {
  DocumentSelection,
  DocumentTextService,
} from './document-text.service.js';
import type { EditionRepository } from './edition.repository.js';
import type {
  DocumentPage,
  DocumentRead,
  EditionRef,
} from './edition.types.js';
import type { ReadAccessService } from './read-access.service.js';

export interface DocumentListInput {
  readonly ref: EditionRef;
  readonly afterPath?: string | undefined;
  readonly limit?: number | undefined;
}

/** A current member lists and reads the documents of a retained edition. */
export class OrdinaryDocumentService {
  constructor(
    private readonly access: ReadAccessService,
    private readonly editions: Pick<EditionRepository, 'exists'>,
    private readonly listing: DocumentListingService,
    private readonly documents: DocumentTextService,
  ) {}

  /** Keyset page over the edition's documents, ordered by path (C collation). */
  listDocuments(
    actor: Actor,
    { ref, afterPath, limit }: DocumentListInput,
  ): Promise<DocumentPage | NotAvailable> {
    return this.access.readAsMember(actor, ref.collectionId, async (tx) => {
      if (!(await this.editions.exists(tx, ref))) {
        return NOT_AVAILABLE;
      }
      const page = await this.listing.listPage(tx, ref, { afterPath }, limit);
      return withoutDigests(page);
    });
  }

  /** Full text, or a UTF-16 code-unit range `[start, end)`; never truncated silently. */
  readDocument(
    actor: Actor,
    input: DocumentSelection & { readonly ref: EditionRef },
  ): Promise<DocumentRead> {
    const { ref } = input;
    return this.access.readAsMember(actor, ref.collectionId, async (tx) => {
      if (!(await this.editions.exists(tx, ref))) {
        return NOT_AVAILABLE;
      }
      return this.documents.readLive(tx, ref, input);
    });
  }
}
