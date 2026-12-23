import type { Db, Tx } from '@offscreen/db';
import {
  NOT_AVAILABLE,
  type NotAvailable,
} from '../operations/operation.types.js';
import { normalizeMaskedIds, type MaskRefusal } from '../search/mask.rules.js';
import type { DocumentVersionRepository } from './document-version.repository.js';
import type { EditionRepository } from './edition.repository.js';
import type { EditionRef, ExactAuthorize } from './edition.types.js';
import {
  clampHistoryLimit,
  isHistoryCursor,
  isReadableDocumentId,
} from './history.rules.js';
import { splitPage } from './page.rules.js';

export interface DocumentHistoryVersion {
  readonly documentId: string;
  readonly versionId: string;
  readonly fromEdition: number;
  readonly toEdition: number | null;
  readonly path: string;
  readonly title: string;
}

export type DocumentHistoryResult =
  | {
      readonly kind: 'ok';
      readonly versions: readonly DocumentHistoryVersion[];
      /** Pass as `beforeEdition` for the next (older) page. */
      readonly nextBeforeEdition?: number;
    }
  | NotAvailable
  | { readonly kind: 'invalid-cursor' }
  | { readonly kind: 'invalid-query'; readonly reason: MaskRefusal };

export interface HistoryOptions {
  readonly authorize: ExactAuthorize;
  readonly beforeEdition?: number | undefined;
  readonly limit?: number | undefined;
  /** A masked document is not available, exactly like a missing one (Story Play overlay). */
  readonly maskedDocumentIds?: ReadonlySet<string> | undefined;
}

/** A consumer's admitted history of one document up to an exact edition (DC-99). */
export class DocumentHistoryService {
  constructor(
    private readonly editions: Pick<EditionRepository, 'exists'>,
    private readonly versions: Pick<DocumentVersionRepository, 'list'>,
  ) {}

  /**
   * Versions of one document that began at or before `scope.edition`, newest first, keyset
   * on `from_edition`. Authorize first, then the exact edition must exist; a later edition
   * never leaks into a past scope. Runs in the caller's transaction when given one.
   */
  async readDocumentHistory(
    executor: Db | Tx,
    scope: EditionRef,
    documentId: string,
    options: HistoryOptions,
  ): Promise<DocumentHistoryResult> {
    const { beforeEdition } = options;
    if (!isHistoryCursor(beforeEdition)) {
      return { kind: 'invalid-cursor' };
    }
    const masked = normalizeMaskedIds(options.maskedDocumentIds);
    if (!masked.ok) {
      return { kind: 'invalid-query', reason: masked.reason };
    }
    const read = async (tx: Tx): Promise<DocumentHistoryResult> => {
      await options.authorize(tx);
      if (!(await this.editions.exists(tx, scope))) {
        return NOT_AVAILABLE;
      }
      if (!isReadableDocumentId(documentId, masked.ids)) {
        return NOT_AVAILABLE;
      }
      return this.readPage(tx, scope, documentId, options);
    };
    return 'rollback' in executor
      ? read(executor)
      : executor.transaction((tx) => read(tx));
  }

  private async readPage(
    tx: Tx,
    scope: EditionRef,
    documentId: string,
    { beforeEdition, limit }: HistoryOptions,
  ): Promise<DocumentHistoryResult> {
    const size = clampHistoryLimit(limit);
    const rows = await this.versions.list(tx, {
      collectionId: scope.collectionId,
      documentId,
      upToEdition: scope.edition,
      beforeEdition,
      fetch: size + 1,
    });
    // A first page with no version: the document is not in this collection at `scope` (DC-42).
    if (rows.length === 0 && beforeEdition === undefined) {
      return NOT_AVAILABLE;
    }
    const { page, continueAfter } = splitPage(rows, size);
    return {
      kind: 'ok',
      versions: page,
      ...(continueAfter === undefined
        ? {}
        : { nextBeforeEdition: continueAfter.fromEdition }),
    };
  }
}
