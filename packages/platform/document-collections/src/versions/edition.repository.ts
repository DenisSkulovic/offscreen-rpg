import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionEdition } from '../db/index.js';
import type { CurrentEdition, EditionRef } from './edition.types.js';

/** Reads edition rows, what is indexed of them and the snapshot they are read in. */
export class EditionRepository {
  async exists(tx: Tx, ref: EditionRef): Promise<boolean> {
    const [row] = await tx
      .select({ edition: collectionEdition.edition })
      .from(collectionEdition)
      .where(
        and(
          eq(collectionEdition.collectionId, ref.collectionId),
          eq(collectionEdition.edition, ref.edition),
        ),
      );
    return row !== undefined;
  }

  async findCurrent(
    tx: Tx,
    collectionId: string,
  ): Promise<CurrentEdition | undefined> {
    const [row] = await tx
      .select({
        edition: collectionEdition.edition,
        title: collectionEdition.title,
        createdAt: collectionEdition.createdAt,
      })
      .from(collectionEdition)
      .where(eq(collectionEdition.collectionId, collectionId))
      .orderBy(desc(collectionEdition.edition))
      .limit(1);
    return row;
  }

  async findCreatedAt(tx: Tx, ref: EditionRef): Promise<string | undefined> {
    const [head] = await tx
      .select({ createdAt: collectionEdition.createdAt })
      .from(collectionEdition)
      .where(
        and(
          eq(collectionEdition.collectionId, ref.collectionId),
          eq(collectionEdition.edition, ref.edition),
        ),
      );
    return head?.createdAt;
  }

  /** Whether the edition and the one before it both exist in that collection. */
  async existsWithPredecessor(tx: Tx, ref: EditionRef): Promise<boolean> {
    if (ref.edition < 1) {
      return false;
    }
    const editions = await tx
      .select({ edition: collectionEdition.edition })
      .from(collectionEdition)
      .where(
        and(
          eq(collectionEdition.collectionId, ref.collectionId),
          inArray(collectionEdition.edition, [ref.edition - 1, ref.edition]),
        ),
      );
    return editions.length === 2;
  }

  /**
   * Whether the edition's text is searchable from the derived projection: the head edition
   * (its bodies are open versions, hence indexed) or an edition adopted `eager`. The newest
   * edition of an erased collection is no head: its versions were opened again by the erasure,
   * so only its pin says whether they are indexed.
   */
  async isIndexed(tx: Tx, ref: EditionRef): Promise<boolean> {
    const { rows } = await tx.execute<{ readonly indexed: boolean }>(sql`
      SELECT
        (
          (
            ${ref.edition}::int = (
              SELECT
                max(edition)
              FROM
                collection_edition
              WHERE
                collection_id = ${ref.collectionId}::uuid
            )
            AND NOT EXISTS (
              SELECT
                1
              FROM
                document_collection
              WHERE
                id = ${ref.collectionId}::uuid
                AND mode = 'erased'
            )
          )
          OR EXISTS (
            SELECT
              1
            FROM
              collection_indexed_edition
            WHERE
              collection_id = ${ref.collectionId}::uuid
              AND edition = ${ref.edition}::int
              AND mode = 'eager'
          )
        ) AS indexed
    `);
    return rows[0]?.indexed === true;
  }

  async readIsolationLevel(tx: Tx): Promise<string> {
    const { rows } = await tx.execute<{ readonly level: string }>(sql`
      SELECT
        current_setting('transaction_isolation') AS level
    `);
    const [row] = rows;
    if (row === undefined) {
      throw new Error('The database named no isolation level');
    }
    return row.level;
  }
}
