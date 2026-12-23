import type { Tx } from '@offscreen/db';
import {
  NOT_AVAILABLE,
  type NotAvailable,
} from '../operations/operation.types.js';
import type { EditionChangeRepository } from './edition-change.repository.js';
import type { EditionRepository } from './edition.repository.js';
import type { EditionRef } from './edition.types.js';
import { MAX_PAGE } from './page.rules.js';

/** One document version on either side of an edition boundary. */
interface VersionAt {
  readonly versionId: string;
  readonly path: string;
}

/** A document whose version ended, started or was replaced at an edition. */
export interface EditionChange {
  readonly documentId: string;
  /** The version that ended at the edition; null for a document added there. */
  readonly before: VersionAt | null;
  /** The version that started at the edition; null for a document removed there. */
  readonly after: VersionAt | null;
}

const versionAt = (
  versionId: string | null,
  path: string | null,
): VersionAt | null =>
  versionId === null || path === null ? null : { versionId, path };

/** The delta between an edition and the one before it. */
export class EditionChangeService {
  constructor(
    private readonly editions: Pick<EditionRepository, 'existsWithPredecessor'>,
    private readonly changes: EditionChangeRepository,
  ) {}

  /**
   * The documents changed by `ref.edition` against the edition before it, in document-id order
   * after `afterDocumentId`, at most `limit` (1 to 100; ask one more than a page to learn
   * whether another follows). Ids and paths only. Runs in the caller's transaction, which has
   * authorized the read; `not-available` when either edition does not exist.
   */
  async readEditionChanges(
    tx: Tx,
    ref: EditionRef,
    page: {
      readonly afterDocumentId?: string | undefined;
      readonly limit: number;
    },
  ): Promise<
    { readonly kind: 'ok'; readonly changes: EditionChange[] } | NotAvailable
  > {
    if (!(await this.editions.existsWithPredecessor(tx, ref))) {
      return NOT_AVAILABLE;
    }
    const fetch = Math.min(Math.max(Math.floor(page.limit) || 1, 1), MAX_PAGE);
    const rows = await this.changes.list(tx, ref, page.afterDocumentId, fetch);
    return {
      kind: 'ok',
      changes: rows.map((row) => ({
        documentId: row.documentId,
        before: versionAt(row.beforeVersionId, row.beforePath),
        after: versionAt(row.afterVersionId, row.afterPath),
      })),
    };
  }
}
