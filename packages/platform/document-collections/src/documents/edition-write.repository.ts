import { and, eq, inArray, isNull, max } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  collectionDocument,
  collectionDocumentVersion,
  collectionEdition,
} from '../db/tables.js';
import type { ChangedVersion } from './edit.types.js';

/** Writes an edition and its version intervals, and reads back what it changed. */
export class EditionWriteRepository {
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

  async insertVersions(
    tx: Tx,
    rows: (typeof collectionDocumentVersion.$inferInsert)[],
  ): Promise<void> {
    await tx.insert(collectionDocumentVersion).values(rows);
  }

  async listOpenedAt(
    tx: Tx,
    collectionId: string,
    edition: number,
  ): Promise<ChangedVersion[]> {
    return tx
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
  ): Promise<{ documentId: string }[]> {
    return tx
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
