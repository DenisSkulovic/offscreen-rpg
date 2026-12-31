import type { Db, Tx } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import type { CollectionErasureRepository } from './collection-erasure.repository.js';
import { isStillReferredTo } from './erasure.rules.js';

export type ErasureResult =
  { readonly kind: 'erased' } | { readonly kind: 'in_use' };

const ERASED: ErasureResult = { kind: 'erased' };

const IN_USE: ErasureResult = { kind: 'in_use' };

/** Every edition comes after it: with nothing adopted, nothing is kept. */
const NOTHING_KEPT = -1;

/**
 * Erases a collection. Everything up to its newest adopted edition is kept, unchanged for
 * whoever adopted; all that came after, and every trace of who made it, goes. Without an
 * adoption the whole collection goes. For a trusted consumer, which decides which collection
 * goes: it asks no role and cannot be undone.
 */
export class CollectionErasureService {
  constructor(
    private readonly locks: Pick<CollectionLockRepository, 'lockRoot'>,
    private readonly erasures: CollectionErasureRepository,
    private readonly store: Pick<TextStoreService, 'eraseScope' | 'eraseTexts'>,
  ) {}

  /** A collection that is already gone is `erased`, so a repeat succeeds. */
  async eraseCollection(db: Db, collectionId: string): Promise<ErasureResult> {
    try {
      return await db.transaction((tx) => this.eraseLocked(tx, collectionId));
    } catch (error) {
      // Which packages refer to a collection is theirs to know: the database says that one does,
      // and the whole transaction is taken back.
      if (isStillReferredTo(error)) {
        return IN_USE;
      }
      throw error;
    }
  }

  /**
   * After adoptions of a marked collection were given back: what no adoption reaches any more
   * goes, in the caller's transaction, which holds the root locked.
   */
  async eraseUnadopted(tx: Tx, collectionId: string): Promise<void> {
    const kept = await this.erasures.findNewestAdopted(tx, collectionId);
    await this.eraseAfter(tx, collectionId, kept);
  }

  private async eraseLocked(
    tx: Tx,
    collectionId: string,
  ): Promise<ErasureResult> {
    // Serializes the erasure with every write and adoption of the collection.
    const root = await this.locks.lockRoot(tx, collectionId);
    if (root === undefined) {
      return ERASED;
    }
    const kept = await this.erasures.findNewestAdopted(tx, collectionId);
    // Before the deletes: the database lets them go only in a marked collection (DC-184). The
    // mark is final, so an erasure sent again leaves it.
    if (root.mode !== 'erased') {
      await this.erasures.markErased(tx, collectionId);
    }
    await this.eraseAfter(tx, collectionId, kept);
    return ERASED;
  }

  private async eraseAfter(
    tx: Tx,
    collectionId: string,
    kept: number | undefined,
  ): Promise<void> {
    const after = kept ?? NOTHING_KEPT;
    await this.erasures.deleteMemberships(tx, collectionId);
    const unused = await this.erasures.deleteVersionsAfter(
      tx,
      collectionId,
      after,
    );
    await this.erasures.deleteEditionsAfter(tx, collectionId, after);
    await this.erasures.deleteSearchTexts(tx, collectionId, unused);
    if (kept === undefined) {
      await this.store.eraseScope(tx, collectionId);
    } else {
      await this.store.eraseTexts(tx, collectionId, unused);
    }
    await this.erasures.deleteDocumentsWithoutVersion(tx, collectionId);
    if (kept === undefined) {
      await this.erasures.deleteRoot(tx, collectionId);
    }
  }
}
