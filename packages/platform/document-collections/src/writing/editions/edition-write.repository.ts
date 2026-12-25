import { storedText } from '@offscreen/text-versioning/db';
import { and, desc, eq, inArray, isNull, max } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  collectionDocument,
  collectionDocumentVersion,
  collectionEdition,
} from '../../db/index.js';
import type {
  ChangedVersion,
  NewVersion,
  OpenedVersion,
  OpenVersion,
} from './edit.types.js';

const versionColumns = {
  documentId: collectionDocumentVersion.documentId,
  path: collectionDocumentVersion.path,
  title: collectionDocumentVersion.title,
  mediaType: collectionDocumentVersion.mediaType,
  labels: collectionDocumentVersion.labels,
  bodyTextId: collectionDocumentVersion.bodyTextId,
  bodyDigest: storedText.digest,
};

/** The join of a version to its body, a stored text of the version's own collection. */
const versionBody = and(
  eq(storedText.scopeId, collectionDocumentVersion.collectionId),
  eq(storedText.id, collectionDocumentVersion.bodyTextId),
);

/**
 * The versions an edit is planned against, the writes of an edition and its version intervals,
 * and what it changed.
 */
export class EditionWriteRepository {
  async listOpen(tx: Tx, collectionId: string): Promise<OpenVersion[]> {
    return await tx
      .select({
        ...versionColumns,
        versionId: collectionDocumentVersion.versionId,
      })
      .from(collectionDocumentVersion)
      .innerJoin(storedText, versionBody)
      .where(
        and(
          eq(collectionDocumentVersion.collectionId, collectionId),
          isNull(collectionDocumentVersion.toEdition),
        ),
      );
  }

  /** The explicit version, or the last retained one, of a currently removed document. */
  async findRetained(
    tx: Tx,
    collectionId: string,
    documentId: string,
    versionId: string | undefined,
  ): Promise<NewVersion | undefined> {
    const [row] = await tx
      .select(versionColumns)
      .from(collectionDocumentVersion)
      .innerJoin(storedText, versionBody)
      .where(
        and(
          eq(collectionDocumentVersion.collectionId, collectionId),
          eq(collectionDocumentVersion.documentId, documentId),
          versionId === undefined
            ? undefined
            : eq(collectionDocumentVersion.versionId, versionId),
        ),
      )
      .orderBy(desc(collectionDocumentVersion.fromEdition))
      .limit(1);
    return row;
  }

  async findHeadEdition(
    tx: Tx,
    collectionId: string,
  ): Promise<number | undefined> {
    const [head] = await tx
      .select({ edition: max(collectionEdition.edition) })
      .from(collectionEdition)
      .where(eq(collectionEdition.collectionId, collectionId));
    return head?.edition ?? undefined;
  }

  async findTitle(
    tx: Tx,
    collectionId: string,
    edition: number,
  ): Promise<string | undefined> {
    const [row] = await tx
      .select({ title: collectionEdition.title })
      .from(collectionEdition)
      .where(
        and(
          eq(collectionEdition.collectionId, collectionId),
          eq(collectionEdition.edition, edition),
        ),
      );
    return row?.title;
  }

  async insertEdition(
    tx: Tx,
    row: {
      readonly collectionId: string;
      readonly edition: number;
      readonly title: string;
      readonly operationId: string;
    },
  ): Promise<void> {
    await tx.insert(collectionEdition).values(row);
  }

  /** Ends the open intervals of these versions; returns how many it ended. */
  async closeIntervals(
    tx: Tx,
    collectionId: string,
    edition: number,
    versionIds: readonly string[],
  ): Promise<number> {
    const closed = await tx
      .update(collectionDocumentVersion)
      .set({ toEdition: edition })
      .where(
        and(
          eq(collectionDocumentVersion.collectionId, collectionId),
          inArray(collectionDocumentVersion.versionId, [...versionIds]),
          isNull(collectionDocumentVersion.toEdition),
        ),
      )
      .returning({ versionId: collectionDocumentVersion.versionId });
    return closed.length;
  }

  async insertDocuments(
    tx: Tx,
    collectionId: string,
    documentIds: readonly string[],
  ): Promise<void> {
    await tx
      .insert(collectionDocument)
      .values(documentIds.map((id) => ({ id, collectionId })));
  }

  async insertVersions(tx: Tx, rows: readonly OpenedVersion[]): Promise<void> {
    await tx
      .insert(collectionDocumentVersion)
      .values(rows.map((row) => ({ ...row, labels: [...row.labels] })));
  }

  async listOpenedAt(
    tx: Tx,
    collectionId: string,
    edition: number,
  ): Promise<ChangedVersion[]> {
    return await tx
      .select({
        documentId: collectionDocumentVersion.documentId,
        versionId: collectionDocumentVersion.versionId,
        path: collectionDocumentVersion.path,
      })
      .from(collectionDocumentVersion)
      .where(
        and(
          eq(collectionDocumentVersion.collectionId, collectionId),
          eq(collectionDocumentVersion.fromEdition, edition),
        ),
      );
  }

  async listEndedAt(
    tx: Tx,
    collectionId: string,
    edition: number,
  ): Promise<{ readonly documentId: string }[]> {
    return await tx
      .select({ documentId: collectionDocumentVersion.documentId })
      .from(collectionDocumentVersion)
      .where(
        and(
          eq(collectionDocumentVersion.collectionId, collectionId),
          eq(collectionDocumentVersion.toEdition, edition),
        ),
      );
  }
}
