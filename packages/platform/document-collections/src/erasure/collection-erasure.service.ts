import type { Db, Tx } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import type { CollectionErasureRepository } from './collection-erasure.repository.js';
import { isStillReferredTo } from './erasure.rules.js';

export type ErasureResult =
  { readonly kind: 'erased' } | { readonly kind: 'in_use' };

const ERASED: ErasureResult = { kind: 'erased' };

const IN_USE: ErasureResult = { kind: 'in_use' };

/**
 * Erases a whole collection that nobody uses, so that no word, name or member of it is kept.
 * For a trusted consumer, which decides which collection goes: it asks no role and cannot be
 * undone.
 */
export class CollectionErasureService {
  constructor(
    private readonly locks: Pick<CollectionLockRepository, 'lockRoot'>,
    private readonly erasures: CollectionErasureRepository,
    private readonly store: Pick<TextStoreService, 'eraseScope'>,
  ) {}

  /** A collection that is already gone is `erased`, so a repeat succeeds. */
  async eraseCollection(db: Db, collectionId: string): Promise<ErasureResult> {
    try {
      return await db.transaction((tx) => this.eraseUnused(tx, collectionId));
    } catch (error) {
      // Which packages refer to a collection is theirs to know: the database says that one does,
      // and the whole transaction is taken back.
      if (isStillReferredTo(error)) {
        return IN_USE;
      }
      throw error;
    }
  }

  private async eraseUnused(
    tx: Tx,
    collectionId: string,
  ): Promise<ErasureResult> {
    // Serializes the erasure with every write and adoption of the collection.
    const root = await this.locks.lockRoot(tx, collectionId);
    if (root === undefined) {
      return ERASED;
    }
    if (await this.erasures.hasAdoption(tx, collectionId)) {
      return IN_USE;
    }
    // Before the deletes: the database lets them go only in a marked collection (DC-184).
    await this.erasures.markErased(tx, collectionId);
    await this.store.eraseScope(tx, collectionId);
    await this.erasures.deleteCollection(tx, collectionId);
    return ERASED;
  }
}
