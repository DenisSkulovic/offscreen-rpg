import type { Db } from '@offscreen/db';
import { canonicalDigest } from '../operations/operation-digest.rules.js';
import type { Actor } from '../operations/operation.types.js';
import type { CollectionRepository } from './collection.repository.js';
import { lifecycleSchema } from './collection.schema.js';
import type {
  InvalidInput,
  OwnerWriteResult,
  RestoreResult,
  RetireResult,
} from './collection.types.js';
import { toInvalidInput } from './invalid-input.mapper.js';
import type { OwnerWriteService } from './owner-write.service.js';

/** Retires and restores ordinary collections. */
export class CollectionLifecycleService {
  constructor(
    private readonly db: Db,
    private readonly collections: CollectionRepository,
    private readonly ownerWrites: OwnerWriteService,
  ) {}

  /**
   * Retires an active collection (DC-8): reversible, nothing is deleted, and its editions,
   * members and visibility are kept. While retired only its Owners read it (DC-9).
   */
  retire(actor: Actor, input: unknown): Promise<RetireResult> {
    return this.setRetired(actor, input, 'collection-retired');
  }

  /** Restores a retired collection with its editions, members and visibility (DC-8). */
  restore(actor: Actor, input: unknown): Promise<RestoreResult> {
    return this.setRetired(actor, input, 'collection-restored');
  }

  private async setRetired<
    D extends 'collection-retired' | 'collection-restored',
  >(
    actor: Actor,
    input: unknown,
    done: D,
  ): Promise<OwnerWriteResult<D | 'unchanged'> | InvalidInput> {
    const parsed = lifecycleSchema.safeParse(input);
    if (!parsed.success) {
      return toInvalidInput(parsed.error);
    }
    const { collectionId, operationId } = parsed.data;
    const retire = done === 'collection-retired';
    const action = retire ? 'retire-collection' : 'restore-collection';
    const digest = canonicalDigest(action, actor, { collectionId });
    const kinds = [done, 'unchanged' as const];
    return this.db.transaction((tx) =>
      this.ownerWrites.write<D | 'unchanged', never>(
        tx,
        actor,
        { action, collectionId, operationId, digest, kinds },
        async (root) => {
          if ((root.retiredAt !== null) === retire) {
            return 'unchanged';
          }
          await this.collections.setRetired(tx, collectionId, retire);
          return done;
        },
      ),
    );
  }
}
