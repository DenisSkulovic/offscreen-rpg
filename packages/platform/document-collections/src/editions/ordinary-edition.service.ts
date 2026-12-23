import {
  NOT_AVAILABLE,
  type Actor,
  type NotAvailable,
} from '../operations/operation.types.js';
import type { DocumentVersionRepository } from './document-version.repository.js';
import type { EditionRepository } from './edition.repository.js';
import { clampLimit, splitPage } from './page.rules.js';
import type { ReadAccessService } from './read-access.service.js';

export interface MemberHistoryVersion {
  readonly versionId: string;
  readonly fromEdition: number;
  readonly toEdition: number | null;
  readonly path: string;
  readonly title: string;
}

export interface MemberHistoryInput {
  readonly collectionId: string;
  readonly documentId: string;
  readonly beforeEdition?: number;
  readonly limit?: number;
}

/** A current member reads a collection's head edition and a document's retained versions. */
export class OrdinaryEditionService {
  constructor(
    private readonly access: ReadAccessService,
    private readonly editions: Pick<EditionRepository, 'findCurrent'>,
    private readonly versions: Pick<DocumentVersionRepository, 'list'>,
  ) {}

  getCurrentEdition(
    actor: Actor,
    collectionId: string,
  ): Promise<
    | {
        readonly kind: 'ok';
        readonly edition: number;
        readonly title: string;
        readonly createdAt: string;
      }
    | NotAvailable
  > {
    return this.access.readAsMember(actor, collectionId, async (tx) => {
      const row = await this.editions.findCurrent(tx, collectionId);
      return row === undefined
        ? NOT_AVAILABLE
        : { kind: 'ok' as const, ...row };
    });
  }

  /** A document's retained versions, newest first, keyset on `from_edition`. */
  listDocumentHistory(
    actor: Actor,
    input: MemberHistoryInput,
  ): Promise<
    | {
        readonly kind: 'ok';
        readonly versions: readonly MemberHistoryVersion[];
        readonly nextBeforeEdition?: number;
      }
    | NotAvailable
  > {
    const { collectionId, documentId, beforeEdition } = input;
    return this.access.readAsMember(actor, collectionId, async (tx) => {
      const limit = clampLimit(input.limit);
      const rows = await this.versions.list(tx, {
        collectionId,
        documentId,
        beforeEdition,
        fetch: limit + 1,
      });
      // A first page with no version: the document is not in this collection (DC-42).
      if (rows.length === 0 && beforeEdition === undefined) {
        return NOT_AVAILABLE;
      }
      const { page, continueAfter } = splitPage(rows, limit);
      return {
        kind: 'ok' as const,
        versions: page.map(({ documentId: _, ...version }) => version),
        ...(continueAfter === undefined
          ? {}
          : { nextBeforeEdition: continueAfter.fromEdition }),
      };
    });
  }
}
