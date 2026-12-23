import type { Db } from '@offscreen/db';
import { canonicalDigest } from '../operations/operation-digest.rules.js';
import type { Actor } from '../operations/operation.types.js';
import { createCollectionSchema } from './collection.schema.js';
import type { CreateCollectionResult } from './collection.types.js';
import type { GrantRepository } from './grant.repository.js';
import { toInvalidInput } from './invalid-input.mapper.js';
import type { RootClaimService } from './root-claim.service.js';

/** Creates ordinary collections. */
export class CollectionCreationService {
  constructor(
    private readonly db: Db,
    private readonly roots: RootClaimService,
    private readonly grants: GrantRepository,
  ) {}

  /**
   * The root, genesis edition 0 and the creator's first owner grant commit together. The
   * root carries the creation receipt (creator + operation id + digest), so a retry
   * resolves to the same collection.
   */
  async create(actor: Actor, input: unknown): Promise<CreateCollectionResult> {
    const parsed = createCollectionSchema.safeParse(input);
    if (!parsed.success) {
      return toInvalidInput(parsed.error);
    }
    const { operationId, title } = parsed.data;
    const root = {
      creatorUserId: actor.userId,
      creationOperationId: operationId,
      creationDigest: canonicalDigest('create-collection', actor, { title }),
      mode: 'ordinary',
    } as const;

    return this.db.transaction(async (tx) => {
      const claim = await this.roots.claimRoot(tx, root, title);
      if (claim.kind === 'created' && !claim.replayed) {
        await this.grants.insertGrant(
          tx,
          claim.collectionId,
          actor.userId,
          'owner',
        );
      }
      return claim;
    });
  }
}
