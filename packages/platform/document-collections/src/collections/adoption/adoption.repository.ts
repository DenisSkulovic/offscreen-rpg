import { and, desc, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionEdition, collectionIndexedEdition } from '../../db/index.js';
import type { AdoptableEdition, UnindexedText } from './adoption.types.js';

/** What adoption reads of a source and the pin it records. */
export class AdoptionRepository {
  async findEdition(
    tx: Tx,
    collectionId: string,
    wanted: number | 'current',
  ): Promise<{ readonly edition: number; readonly title: string } | undefined> {
    const [edition] = await tx
      .select({
        edition: collectionEdition.edition,
        title: collectionEdition.title,
      })
      .from(collectionEdition)
      .where(
        wanted === 'current'
          ? eq(collectionEdition.collectionId, collectionId)
          : and(
              eq(collectionEdition.collectionId, collectionId),
              eq(collectionEdition.edition, wanted),
            ),
      )
      .orderBy(desc(collectionEdition.edition))
      .limit(1);
    return edition;
  }

  async listUnindexed(tx: Tx, pin: AdoptableEdition): Promise<UnindexedText[]> {
    const { rows } = await tx.execute<UnindexedText>(sql`
      SELECT DISTINCT
        stored_text.id AS text_id,
        stored_text.byte_length
      FROM
        collection_document_version AS adopted_version
        INNER JOIN stored_text ON stored_text.scope_id = adopted_version.collection_id
        AND stored_text.id = adopted_version.body_text_id
      WHERE
        adopted_version.collection_id = ${pin.collectionId}
        AND adopted_version.from_edition <= ${pin.edition}
        AND (
          adopted_version.to_edition IS NULL
          OR adopted_version.to_edition > ${pin.edition}
        )
        AND NOT EXISTS (
          SELECT
            1
          FROM
            collection_search_text
          WHERE
            collection_search_text.collection_id = stored_text.scope_id
            AND collection_search_text.text_id = stored_text.id
        )
    `);
    return rows;
  }

  /** Records the pin unless it is already recorded; returns whether this call did. */
  async insertPin(
    tx: Tx,
    pin: AdoptableEdition,
    mode: 'eager' | 'on-demand',
  ): Promise<boolean> {
    const inserted = await tx
      .insert(collectionIndexedEdition)
      .values({
        collectionId: pin.collectionId,
        edition: pin.edition,
        mode,
      })
      .onConflictDoNothing()
      .returning({ edition: collectionIndexedEdition.edition });
    return inserted.length > 0;
  }
}
