import { and, count, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionGrant } from '../db/index.js';
import type { GrantRole } from '../operations/operation.types.js';

/** The current memberships of a collection, changed under its root lock. */
export class GrantRepository {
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
