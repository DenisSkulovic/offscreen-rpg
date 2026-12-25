import { and, count, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  collectionEdition,
  collectionGrant,
  documentCollection,
} from '../db/index.js';
import type { GrantRole } from '../operations/operation.types.js';
import type { NewRoot } from './collection.types.js';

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
  ): Promise<{ readonly id: string; readonly digest: string } | undefined> {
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
