import type { Tx } from '@offscreen/db';
import {
  NOT_AVAILABLE,
  type NotAvailable,
} from '../operations/operation.types.js';
import { normalizeMaskedIds, type MaskRefusal } from '../search/mask.rules.js';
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
  ExactAuthorize,
  ExactDocument,
} from './edition.types.js';

export interface ExactListInput {
  readonly ref: EditionRef;
  readonly afterPath?: string;
  readonly limit?: number;
  /** Documents to leave out before paging (DC-100); at most MAX_MASKED_DOCUMENTS. */
  readonly maskedDocumentIds?: ReadonlySet<string>;
  readonly authorize: ExactAuthorize;
}

/** A path listing: the document at one exact path, or the documents under a path prefix. */
export interface PathListing {
  readonly ref: EditionRef;
  readonly path?: string;
  readonly pathPrefix?: string;
  readonly afterPath?: string;
  readonly limit?: number;
  readonly authorize: ExactAuthorize;
}

/** A consumer's admitted reads of one exact edition, in the consumer's transaction. */
export class ExactReadService {
  constructor(
    private readonly editions: Pick<EditionRepository, 'exists'>,
    private readonly listing: DocumentListingService,
    private readonly documents: DocumentTextService,
  ) {}

  async readDocumentAt(
    tx: Tx,
    input: DocumentSelection & {
      readonly ref: EditionRef;
      readonly authorize: ExactAuthorize;
    },
  ): Promise<DocumentRead> {
    await input.authorize(tx);
    if (!(await this.editions.exists(tx, input.ref))) {
      return NOT_AVAILABLE;
    }
    return this.documents.readLive(tx, input.ref, input);
  }

  async listDocumentsAt(
    tx: Tx,
    input: ExactListInput,
  ): Promise<
    | DocumentPage<ExactDocument>
    | NotAvailable
    | { readonly kind: 'invalid-query'; readonly reason: MaskRefusal }
  > {
    const masked = normalizeMaskedIds(input.maskedDocumentIds);
    if (!masked.ok) {
      return { kind: 'invalid-query', reason: masked.reason };
    }
    await input.authorize(tx);
    if (!(await this.editions.exists(tx, input.ref))) {
      return NOT_AVAILABLE;
    }
    return this.listing.listPage(
      tx,
      input.ref,
      { afterPath: input.afterPath, excluded: masked.ids },
      input.limit,
    );
  }

  /**
   * The live documents at an exact edition narrowed by path (DC-102), in path order, a page at
   * a time. The caller authorizes (DC-47); the prefix is matched literally.
   */
  async listDocumentsByPathAt(
    tx: Tx,
    input: PathListing,
  ): Promise<DocumentPage | NotAvailable> {
    await input.authorize(tx);
    if (!(await this.editions.exists(tx, input.ref))) {
      return NOT_AVAILABLE;
    }
    const { path, pathPrefix, afterPath } = input;
    const page = await this.listing.listPage(
      tx,
      input.ref,
      { path, pathPrefix, afterPath },
      input.limit,
    );
    return withoutDigests(page);
  }
}
