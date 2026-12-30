import { and, desc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  collectionAdoption,
  collectionDocumentVersion,
  collectionEdition,
  collectionGrant,
  collectionIndexedEdition,
  collectionOperation,
  collectionSearchText,
  documentCollection,
} from '../db/index.js';

/** The adoption records, the mark and the deletes of one collection. */
export class CollectionErasureRepository {
  /** The newest edition that somebody holds an adoption of, up to which everything is kept. */
  async findNewestAdopted(
    tx: Tx,
    collectionId: string,
  ): Promise<number | undefined> {
    const [adopted] = await tx
      .select({ edition: collectionAdoption.edition })
      .from(collectionAdoption)
      .where(eq(collectionAdoption.collectionId, collectionId))
      .orderBy(desc(collectionAdoption.edition))
      .limit(1);
    return adopted?.edition;
  }

  /**
   * The root says that its collection is erased, and no longer who created it or whom it is
   * shared with publicly. The database never takes this back.
   */
  async markErased(tx: Tx, collectionId: string): Promise<void> {
    await tx
      .update(documentCollection)
      .set({
        mode: 'erased',
        creatorUserId: null,
        creationOperationId: null,
        creationDigest: null,
        managerScopeId: null,
        retiredAt: null,
        isPublic: false,
      })
      .where(eq(documentCollection.id, collectionId));
  }

  async deleteMemberships(tx: Tx, collectionId: string): Promise<void> {
    await tx
      .delete(collectionGrant)
      .where(eq(collectionGrant.collectionId, collectionId));
  }

  /**
   * The pins and versions that begin after the edition, and every later end of a version that
   * stays. Returns the texts that no remaining version uses.
   */
  async deleteVersionsAfter(
    tx: Tx,
    collectionId: string,
    edition: number,
  ): Promise<string[]> {
    await tx
      .delete(collectionIndexedEdition)
      .where(
        and(
          eq(collectionIndexedEdition.collectionId, collectionId),
          gt(collectionIndexedEdition.edition, edition),
        ),
      );
    const { rows } = await tx.execute<{ readonly text_id: string }>(sql`
      WITH
        gone AS (
          DELETE FROM collection_document_version
          WHERE
            collection_id = ${collectionId}
            AND from_edition > ${edition}
          RETURNING
            body_text_id
        )
      SELECT DISTINCT
        body_text_id AS text_id
      FROM
        gone
      WHERE
        NOT EXISTS (
          SELECT
            1
          FROM
            collection_document_version AS kept
          WHERE
            kept.collection_id = ${collectionId}
            AND kept.from_edition <= ${edition}
            AND kept.body_text_id = gone.body_text_id
        )
    `);
    await tx
      .update(collectionDocumentVersion)
      .set({ toEdition: null })
      .where(
        and(
          eq(collectionDocumentVersion.collectionId, collectionId),
          gt(collectionDocumentVersion.toEdition, edition),
        ),
      );
    return rows.map((row) => row.text_id);
  }

  /**
   * The later editions, and every record of an operation: a kept edition loses its link to the
   * one that made it.
   */
  async deleteEditionsAfter(
    tx: Tx,
    collectionId: string,
    edition: number,
  ): Promise<void> {
    await tx
      .update(collectionEdition)
      .set({ operationId: null })
      .where(
        and(
          eq(collectionEdition.collectionId, collectionId),
          isNotNull(collectionEdition.operationId),
        ),
      );
    await tx
      .delete(collectionEdition)
      .where(
        and(
          eq(collectionEdition.collectionId, collectionId),
          gt(collectionEdition.edition, edition),
        ),
      );
    await tx
      .delete(collectionOperation)
      .where(eq(collectionOperation.collectionId, collectionId));
  }

  /** Chunks go with their search text. The stored texts themselves are the text store's. */
  async deleteSearchTexts(
    tx: Tx,
    collectionId: string,
    textIds: readonly string[],
  ): Promise<void> {
    await tx
      .delete(collectionSearchText)
      .where(
        and(
          eq(collectionSearchText.collectionId, collectionId),
          sql`${collectionSearchText.textId} = ANY (${sql.param([...textIds])}::uuid[])`,
        ),
      );
  }

  /** A document without a version was made after everything that is kept. */
  async deleteDocumentsWithoutVersion(
    tx: Tx,
    collectionId: string,
  ): Promise<void> {
    await tx.execute(sql`
      DELETE FROM collection_document AS made
      WHERE
        made.collection_id = ${collectionId}
        AND NOT EXISTS (
          SELECT
            1
          FROM
            collection_document_version AS version
          WHERE
            version.collection_id = made.collection_id
            AND version.document_id = made.id
        )
    `);
  }

  async deleteRoot(tx: Tx, collectionId: string): Promise<void> {
    await tx
      .delete(documentCollection)
      .where(eq(documentCollection.id, collectionId));
  }
}
