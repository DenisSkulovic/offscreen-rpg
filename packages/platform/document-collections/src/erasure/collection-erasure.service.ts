import type { Db, Tx } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import type { CollectionErasureRepository } from './collection-erasure.repository.js';
import { isStillReferredTo } from './erasure.rules.js';

export type ErasureResult =
  { readonly kind: 'erased' } | { readonly kind: 'in_use' };

/** Whether the root goes too when nothing of the collection is kept. */
type Root = 'deleted' | 'kept';

const ERASED: ErasureResult = { kind: 'erased' };

const IN_USE: ErasureResult = { kind: 'in_use' };

/** Every edition comes after it: with nothing adopted, nothing is kept. */
const NOTHING_KEPT = -1;

/**
 * Erases a collection. Everything up to its newest adopted edition is kept, unchanged for
 * whoever adopted; all that came after, and every trace of who made it, goes. Without an
 * adoption the whole collection goes, or all but its bare root for a consumer that keeps
 * referring to it. For a trusted consumer, which decides which collection goes: it asks no role
 * and cannot be undone.
 */
export class CollectionErasureService {
  constructor(
    private readonly locks: Pick<CollectionLockRepository, 'lockRoot'>,
    private readonly erasures: CollectionErasureRepository,
    private readonly store: Pick<TextStoreService, 'eraseScope' | 'eraseTexts'>,
  ) {}

  /**
   * A collection that is already gone is `erased`, so a repeat succeeds. In a caller's
   * transaction the erasure is a savepoint of it, which goes on after a refusal.
   */
  async eraseCollection(
    on: Db | Tx,
    collectionId: string,
  ): Promise<ErasureResult> {
    return await this.unlessReferredTo(on, (tx) =>
      this.eraseLocked(tx, collectionId, 'deleted'),
    );
  }

  /**
   * DC-191: all that the collection holds goes in the consumer's transaction, and the root it
   * refers to stays, bare. A refusal is a savepoint of that transaction, which goes on.
   */
  async eraseContent(tx: Tx, collectionId: string): Promise<ErasureResult> {
    return await this.unlessReferredTo(tx, (savepoint) =>
      this.eraseLocked(savepoint, collectionId, 'kept'),
    );
  }

  /**
   * After adoptions of a marked collection were given back: what no adoption reaches any more
   * goes, in the caller's transaction, which holds the root locked.
   */
  async eraseUnadopted(tx: Tx, collectionId: string): Promise<void> {
    const kept = await this.erasures.findNewestAdopted(tx, collectionId);
    await this.eraseAfter(tx, collectionId, kept, 'deleted');
  }

  private async unlessReferredTo(
    on: Db | Tx,
    erase: (tx: Tx) => Promise<ErasureResult>,
  ): Promise<ErasureResult> {
    try {
      return await on.transaction(erase);
    } catch (error) {
      // Which packages refer to a collection is theirs to know: the database says that one does,
      // and the whole erasure is taken back.
      if (isStillReferredTo(error)) {
        return IN_USE;
      }
      throw error;
    }
  }

  private async eraseLocked(
    tx: Tx,
    collectionId: string,
    root: Root,
  ): Promise<ErasureResult> {
    // Serializes the erasure with every write and adoption of the collection.
    const locked = await this.locks.lockRoot(tx, collectionId);
    if (locked === undefined) {
      return ERASED;
    }
    const kept = await this.erasures.findNewestAdopted(tx, collectionId);
    // Before the deletes: the database lets them go only in a marked collection (DC-184). The
    // mark is final, so an erasure sent again leaves it.
    if (locked.mode !== 'erased') {
      await this.erasures.markErased(tx, collectionId);
    }
    await this.eraseAfter(tx, collectionId, kept, root);
    return ERASED;
  }

  private async eraseAfter(
    tx: Tx,
    collectionId: string,
    kept: number | undefined,
    root: Root,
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
    if (kept === undefined && root === 'deleted') {
      await this.erasures.deleteRoot(tx, collectionId);
    }
  }
}
