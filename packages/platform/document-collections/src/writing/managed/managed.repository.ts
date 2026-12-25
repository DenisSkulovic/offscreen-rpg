import { desc, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionEdition, documentCollection } from '../../db/index.js';
import type { ManagedEdition } from './managed.types.js';

/** What a manager's read needs of a managed collection. */
export class ManagedCollectionRepository {
  async findRoot(
    tx: Tx,
    collectionId: string,
  ): Promise<
    | { readonly mode: string; readonly managerScopeId: string | null }
    | undefined
  > {
    const [root] = await tx
      .select({
        mode: documentCollection.mode,
        managerScopeId: documentCollection.managerScopeId,
      })
      .from(documentCollection)
      .where(eq(documentCollection.id, collectionId));
    return root;
  }

  async findHeadEdition(
    tx: Tx,
    collectionId: string,
  ): Promise<ManagedEdition | undefined> {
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
}
