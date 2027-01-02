import type { Db } from '@offscreen/db';
import type {
  CollectionErasureService,
  ErasureResult,
} from '../erasure/collection-erasure.service.js';
import type { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import type { Actor } from '../operations/operation.types.js';
import type { CollectionRepository } from './collection.repository.js';
import { decideEraseCount } from './grant.rules.js';

export type OwnCollectionsResult =
  | {
      readonly kind: 'erased';
      readonly erased: number;
      /** Whether such collections remain for a next call. */
      readonly more: boolean;
    }
  | { readonly kind: 'in_use'; readonly erased: number };

/** `kept`: under its lock it was no longer the account's alone. */
type Outcome = ErasureResult['kind'] | 'kept';

/**
 * Erases the private collections that a deleted account alone is in (DC-192). For a trusted
 * consumer, which decides which account is gone: it asks no right and cannot be undone.
 */
export class OwnCollectionErasureService {
  constructor(
    private readonly collections: Pick<
      CollectionRepository,
      'listOwnCollections' | 'isOwnCollection'
    >,
    private readonly locks: Pick<CollectionLockRepository, 'lockRoot'>,
    private readonly erasure: Pick<CollectionErasureService, 'eraseCollection'>,
  ) {}

  /**
   * `limit` is the most to erase in this call, so that a consumer with a deadline can stop
   * between two collections (DC-194).
   */
  async eraseOwnCollections(
    db: Db,
    account: Actor,
    limit?: number,
  ): Promise<OwnCollectionsResult> {
    const found = await this.collections.listOwnCollections(
      db,
      account.userId,
      decideEraseCount(limit),
    );
    let erased = 0;
    for (const collectionId of found) {
      const outcome = await this.eraseIfStillOwn(
        db,
        collectionId,
        account.userId,
      );
      if (outcome === 'in_use') {
        return { kind: 'in_use', erased };
      }
      if (outcome === 'erased') {
        erased += 1;
      }
    }
    const remaining = await this.collections.listOwnCollections(
      db,
      account.userId,
      1,
    );
    return { kind: 'erased', erased, more: remaining.length > 0 };
  }

  /**
   * The root lock is the one every write of the collection takes first, so a member added or a
   * publication is either seen by the question or comes after the erasure.
   */
  private async eraseIfStillOwn(
    db: Db,
    collectionId: string,
    userId: string,
  ): Promise<Outcome> {
    return await db.transaction(async (tx) => {
      await this.locks.lockRoot(tx, collectionId);
      if (!(await this.collections.isOwnCollection(tx, collectionId, userId))) {
        return 'kept';
      }
      const { kind } = await this.erasure.eraseCollection(tx, collectionId);
      return kind;
    });
  }
}
