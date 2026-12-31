import { and, desc, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  collectionAdoption,
  collectionEdition,
  collectionIndexedEdition,
} from '../../db/index.js';
import type { AdoptableEdition, UnindexedText } from './adoption.types.js';

/** What adoption reads of a source, the pin it records and who holds it. */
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

  async insertAdoption(
    tx: Tx,
    pin: AdoptableEdition,
    adopterId: string,
  ): Promise<void> {
    await tx
      .insert(collectionAdoption)
      .values({
        collectionId: pin.collectionId,
        edition: pin.edition,
        adopterId,
      })
      .onConflictDoNothing();
  }

  /** The first records of one adopter, in the order in which their collections are locked. */
  async listAdoptions(
    tx: Tx,
    adopterId: string,
    limit: number,
  ): Promise<AdoptableEdition[]> {
    return await tx
      .select({
        collectionId: collectionAdoption.collectionId,
        edition: collectionAdoption.edition,
      })
      .from(collectionAdoption)
      .where(eq(collectionAdoption.adopterId, adopterId))
      .orderBy(collectionAdoption.collectionId, collectionAdoption.edition)
      .limit(limit);
  }

  /** Exactly the listed records: one that was written after the list stays. */
  async deleteAdoptions(
    tx: Tx,
    adopterId: string,
    listed: readonly AdoptableEdition[],
  ): Promise<void> {
    const collectionIds = listed.map((record) => record.collectionId);
    const editions = listed.map((record) => record.edition);
    await tx.execute(sql`
      DELETE FROM collection_adoption
      WHERE
        adopter_id = ${adopterId}
        AND (collection_id, edition) IN (
          SELECT
            collection_id,
            edition
          FROM
            unnest(
              ${sql.param(collectionIds)}::uuid[],
              ${sql.param(editions)}::int[]
            ) AS listed (collection_id, edition)
        )
    `);
  }

  async hasAdoptionBy(tx: Tx, adopterId: string): Promise<boolean> {
    const held = await tx
      .select({ edition: collectionAdoption.edition })
      .from(collectionAdoption)
      .where(eq(collectionAdoption.adopterId, adopterId))
      .limit(1);
    return held.length > 0;
  }
}
