import { and, count, eq, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  collectionEdition,
  collectionGrant,
  documentCollection,
} from '../db/index.js';
import type { GrantRole } from '../operations/operation.types.js';
import type { NewRoot } from './collection.types.js';

/** Holds for a membership whose collection has another member. */
const HAS_ANOTHER_MEMBER = sql`
  EXISTS (
    SELECT
      1
    FROM
      collection_grant AS other
    WHERE
      other.collection_id = collection_grant.collection_id
      AND other.user_id <> collection_grant.user_id
  )
`;

/** Holds for a membership whose collection has another member or is public (DC-168). */
const OTHERS_ALSO_USE_IT = sql`
  (
    ${HAS_ANOTHER_MEMBER}
    OR EXISTS (
      SELECT
        1
      FROM
        document_collection AS root
      WHERE
        root.id = collection_grant.collection_id
        AND root.is_public
    )
  )
`;

/**
 * Private, with this member alone (DC-192). Not the negation of the condition above: both parts
 * are asked of one membership after the other, in the order of the account's index, until the page
 * is full. As `NOT EXISTS` they become joins, for which PostgreSQL reads all memberships of the
 * account, or every collection.
 */
const ONLY_THEIRS = sql`
  ${HAS_ANOTHER_MEMBER} IS NOT TRUE
  AND (
    SELECT
      root.is_public
    FROM
      document_collection AS root
    WHERE
      root.id = collection_grant.collection_id
  ) IS NOT TRUE
`;

/**
 * The collection roots and their genesis editions, and the current memberships, changed under
 * the root lock.
 */
export class CollectionRepository {
  /** False when the creator's operation id already has a root. */
  async insertRoot(tx: Tx, id: string, root: NewRoot): Promise<boolean> {
    const inserted = await tx
      .insert(documentCollection)
      .values({ id, ...root })
      .onConflictDoNothing()
      .returning({ id: documentCollection.id });
    return inserted.length > 0;
  }

  async findByCreation(
    tx: Tx,
    creatorUserId: string,
    operationId: string,
  ): Promise<
    { readonly id: string; readonly digest: string | null } | undefined
  > {
    const [existing] = await tx
      .select({
        id: documentCollection.id,
        digest: documentCollection.creationDigest,
      })
      .from(documentCollection)
      .where(
        and(
          eq(documentCollection.creatorUserId, creatorUserId),
          eq(documentCollection.creationOperationId, operationId),
        ),
      );
    return existing;
  }

  async insertGenesisEdition(
    tx: Tx,
    collectionId: string,
    title: string,
  ): Promise<void> {
    await tx
      .insert(collectionEdition)
      .values({ collectionId, edition: 0, title });
  }

  async setRetired(
    tx: Tx,
    collectionId: string,
    retired: boolean,
  ): Promise<void> {
    await tx
      .update(documentCollection)
      .set({ retiredAt: retired ? sql`now()` : null })
      .where(eq(documentCollection.id, collectionId));
  }

  async insertGrant(
    tx: Tx,
    collectionId: string,
    userId: string,
    role: GrantRole,
  ): Promise<void> {
    await tx.insert(collectionGrant).values({ collectionId, userId, role });
  }

  async updateRole(
    tx: Tx,
    collectionId: string,
    userId: string,
    role: GrantRole,
  ): Promise<void> {
    await tx
      .update(collectionGrant)
      .set({ role })
      .where(
        and(
          eq(collectionGrant.collectionId, collectionId),
          eq(collectionGrant.userId, userId),
        ),
      );
  }

  async deleteGrant(
    tx: Tx,
    collectionId: string,
    userId: string,
  ): Promise<void> {
    await tx
      .delete(collectionGrant)
      .where(
        and(
          eq(collectionGrant.collectionId, collectionId),
          eq(collectionGrant.userId, userId),
        ),
      );
  }

  async listSharedMemberships(
    executor: Executor,
    userId: string,
    limit: number,
  ): Promise<string[]> {
    const { rows } = await executor.execute<{
      readonly collectionId: string;
    }>(sql`
      SELECT
        collection_id AS "collectionId"
      FROM
        collection_grant
      WHERE
        user_id = ${userId}
        AND ${OTHERS_ALSO_USE_IT}
      ORDER BY
        collection_id
      LIMIT
        ${limit}
    `);
    return rows.map((row) => row.collectionId);
  }

  async countOnlyMemberships(
    executor: Executor,
    userId: string,
  ): Promise<number> {
    const { rows } = await executor.execute<{
      readonly memberships: number;
    }>(sql`
      SELECT
        count(*)::int AS memberships
      FROM
        collection_grant
      WHERE
        user_id = ${userId}
        AND NOT ${OTHERS_ALSO_USE_IT}
    `);
    return rows[0]?.memberships ?? 0;
  }

  /** The private collections that the account alone is in, in id order. */
  async listOwnCollections(
    executor: Executor,
    userId: string,
    limit: number,
  ): Promise<string[]> {
    const { rows } = await executor.execute<{
      readonly collectionId: string;
    }>(sql`
      SELECT
        collection_id AS "collectionId"
      FROM
        collection_grant
      WHERE
        user_id = ${userId}
        AND ${ONLY_THEIRS}
      ORDER BY
        collection_id
      LIMIT
        ${limit}
    `);
    return rows.map((row) => row.collectionId);
  }

  /** Whether the collection is still private, with the account alone in it. */
  async isOwnCollection(
    tx: Tx,
    collectionId: string,
    userId: string,
  ): Promise<boolean> {
    const { rows } = await tx.execute(sql`
      SELECT
        collection_id
      FROM
        collection_grant
      WHERE
        collection_id = ${collectionId}
        AND user_id = ${userId}
        AND ${ONLY_THEIRS}
    `);
    return rows.length > 0;
  }

  /** False when there is no membership, or nobody else uses the collection any more. */
  async deleteSharedGrant(
    tx: Tx,
    collectionId: string,
    userId: string,
  ): Promise<boolean> {
    const { rows } = await tx.execute(sql`
      DELETE FROM collection_grant
      WHERE
        collection_id = ${collectionId}
        AND user_id = ${userId}
        AND ${OTHERS_ALSO_USE_IT}
      RETURNING
        user_id
    `);
    return rows.length > 0;
  }

  async countOwners(tx: Tx, collectionId: string): Promise<number> {
    const [row] = await tx
      .select({ owners: count() })
      .from(collectionGrant)
      .where(
        and(
          eq(collectionGrant.collectionId, collectionId),
          eq(collectionGrant.role, 'owner' satisfies GrantRole),
        ),
      );
    return row?.owners ?? 0;
  }
}
