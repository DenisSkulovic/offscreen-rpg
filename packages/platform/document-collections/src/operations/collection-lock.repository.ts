import { and, eq } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { collectionGrant, documentCollection } from '../db/tables.js';
import type { GrantRole, LockedRoot } from './operation.types.js';

/** The rows a write locks and checks before it changes a collection. */
export class CollectionLockRepository {
  /**
   * First statement of every write: serializes grants, edits and editions of one
   * collection (root `FOR UPDATE`). Absent when the collection does not exist.
   */
  async lockRoot(
    tx: Tx,
    collectionId: string,
  ): Promise<LockedRoot | undefined> {
    const [root] = await tx
      .select({
        id: documentCollection.id,
        mode: documentCollection.mode,
        retiredAt: documentCollection.retiredAt,
        managerScopeId: documentCollection.managerScopeId,
      })
      .from(documentCollection)
      .where(eq(documentCollection.id, collectionId))
      .for('update');
    return root;
  }

  /** The actor's current membership role, read fresh inside the caller's transaction. */
  async readGrantRole(
    executor: Executor,
    collectionId: string,
    userId: string,
  ): Promise<GrantRole | undefined> {
    const [grant] = await executor
      .select({ role: collectionGrant.role })
      .from(collectionGrant)
      .where(
        and(
          eq(collectionGrant.collectionId, collectionId),
          eq(collectionGrant.userId, userId),
        ),
      );
    return grant === undefined ? undefined : grant.role;
  }
}
