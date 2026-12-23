import { and, desc, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionEdition, collectionIndexedEdition } from '../../db/index.js';
import type { AdoptableEdition, UnindexedText } from './adoption.types.js';

/** What adoption reads of a source and the pin it records. */
export class AdoptionRepository {
  async findEdition(tx: Tx, collectionId: string, wanted: number | 'current') {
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
      select distinct c.id as text_id, c.byte_length
      from collection_document_version v
      join stored_text c
        on c.scope_id = v.collection_id and c.id = v.body_text_id
      where v.collection_id = ${pin.collectionId}
        and v.from_edition <= ${pin.edition}
        and (v.to_edition is null or v.to_edition > ${pin.edition})
        and not exists (
          select 1 from collection_search_text t
          where t.collection_id = c.scope_id and t.text_id = c.id)`);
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
