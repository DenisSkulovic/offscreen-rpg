import { eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  collectionAdoption,
  collectionDocument,
  collectionDocumentVersion,
  collectionEdition,
  collectionGrant,
  collectionIndexedEdition,
  collectionOperation,
  collectionSearchText,
  documentCollection,
} from '../db/index.js';

/** The adoption records, the mark and the rows of one whole collection. */
export class CollectionErasureRepository {
  async hasAdoption(tx: Tx, collectionId: string): Promise<boolean> {
    const adopted = await tx
      .select({ edition: collectionAdoption.edition })
      .from(collectionAdoption)
      .where(eq(collectionAdoption.collectionId, collectionId))
      .limit(1);
    return adopted.length > 0;
  }

  /**
   * The root says that its collection is erased, and no longer who created it or whom it is
   * shared with publicly. The database never takes this back.
   */
  async markErased(tx: Tx, collectionId: string): Promise<void> {
    await tx
      .update(documentCollection)
      .set({
        mode: 'erased',
        creatorUserId: null,
        creationOperationId: null,
        creationDigest: null,
        managerScopeId: null,
        retiredAt: null,
        isPublic: false,
      })
      .where(eq(documentCollection.id, collectionId));
  }

  /**
   * Every row, referring rows before the rows they refer to; chunks go with their search text.
   * The stored texts stay, emptied, in the text store.
   */
  async deleteCollection(tx: Tx, collectionId: string): Promise<void> {
    for (const table of [
      collectionSearchText,
      collectionIndexedEdition,
      collectionDocumentVersion,
      collectionDocument,
      collectionEdition,
      collectionGrant,
      collectionOperation,
    ]) {
      await tx.delete(table).where(eq(table.collectionId, collectionId));
    }
    await tx
      .delete(documentCollection)
      .where(eq(documentCollection.id, collectionId));
  }
}
