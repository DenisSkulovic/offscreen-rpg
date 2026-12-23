import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionGrant, documentCollection } from '../../db/index.js';

/** What deciding an ordinary read needs: the root and the actor's locked member row. */
export class ReadAccessRepository {
  async findRoot(tx: Tx, collectionId: string) {
    const [root] = await tx
      .select({
        mode: documentCollection.mode,
        retiredAt: documentCollection.retiredAt,
      })
      .from(documentCollection)
      .where(eq(documentCollection.id, collectionId));
    return root;
  }

  async lockMemberRole(
    tx: Tx,
    collectionId: string,
    userId: string,
  ): Promise<string | undefined> {
    // FOR SHARE keeps the member row until the read commits: a revocation (which updates
    // or deletes that row) waits for the read, and a revocation committed first is seen.
    const [grant] = await tx
      .select({ role: collectionGrant.role })
      .from(collectionGrant)
      .where(
        and(
          eq(collectionGrant.collectionId, collectionId),
          eq(collectionGrant.userId, userId),
        ),
      )
      .for('share');
    return grant?.role;
  }
}
