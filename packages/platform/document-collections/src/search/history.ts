import { and, desc, eq, lt } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { collectionDocumentVersion } from '../db/tables.js';
import {
  editionExists,
  MAX_PAGE,
  readTransaction,
  type EditionRef,
} from '../editions/read.js';
import { NOT_AVAILABLE, type NotAvailable } from '../operations.js';
import { normalizeMaskedIds, type MaskRefusal } from './mask.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

/** At most `limit + 1` versions up to the scope edition, newest first, before the cursor. */
function versionRows(
  tx: Tx,
  scope: EditionRef,
  documentId: string,
  page: { beforeEdition: number | undefined; limit: number },
) {
  const { beforeEdition, limit } = page;
  return tx
    .select({
      documentId: collectionDocumentVersion.documentId,
      versionId: collectionDocumentVersion.versionId,
      fromEdition: collectionDocumentVersion.fromEdition,
      toEdition: collectionDocumentVersion.toEdition,
      path: collectionDocumentVersion.path,
      title: collectionDocumentVersion.title,
    })
    .from(collectionDocumentVersion)
    .where(
      and(
        eq(collectionDocumentVersion.collectionId, scope.collectionId),
        eq(collectionDocumentVersion.documentId, documentId),
        lt(collectionDocumentVersion.fromEdition, scope.edition + 1),
        beforeEdition === undefined
          ? undefined
          : lt(collectionDocumentVersion.fromEdition, beforeEdition),
      ),
    )
    .orderBy(desc(collectionDocumentVersion.fromEdition))
    .limit(limit + 1);
}

/**
 * Versions of one document that began at or before `scope.edition`, newest first, keyset
 * on `from_edition`. Authorize first, then the exact edition must exist; a later edition
 * never leaks into a past scope.
 */
export async function documentHistory(
  executor: Db | Tx,
  scope: EditionRef,
  documentId: string,
  options: {
    readonly authorize: (tx: Tx) => Promise<void>;
    readonly beforeEdition?: number | undefined;
    readonly limit?: number | undefined;
    /** A masked document is not available, exactly like a missing one (Story Play overlay). */
    readonly maskedDocumentIds?: ReadonlySet<string> | undefined;
  },
): Promise<DocumentHistoryResult> {
  const { beforeEdition } = options;
  if (
    beforeEdition !== undefined &&
    (!Number.isInteger(beforeEdition) || beforeEdition < 1)
  ) {
    return { kind: 'invalid-cursor' };
  }
  const masked = normalizeMaskedIds(options.maskedDocumentIds);
  if (!masked.ok) {
    return { kind: 'invalid-query', reason: masked.reason };
  }
  const limit = Math.min(
    Math.max(Math.floor(options.limit ?? MAX_PAGE) || 1, 1),
    MAX_PAGE,
  );
  return readTransaction(
    executor,
    async (tx): Promise<DocumentHistoryResult> => {
      await options.authorize(tx);
      if (!(await editionExists(tx, scope))) {
        return NOT_AVAILABLE;
      }
      if (!UUID.test(documentId) || masked.ids.has(documentId.toLowerCase())) {
        return NOT_AVAILABLE;
      }
      const rows = await versionRows(tx, scope, documentId, {
        beforeEdition,
        limit,
      });
      // A first page with no version: the document is not in this collection at `scope` (DC-42).
      if (rows.length === 0 && beforeEdition === undefined) {
        return NOT_AVAILABLE;
      }
      const versions = rows.slice(0, limit);
      const last = versions[versions.length - 1];
      return rows.length > limit && last !== undefined
        ? { kind: 'ok', versions, nextBeforeEdition: last.fromEdition }
        : { kind: 'ok', versions };
    },
  );
}
