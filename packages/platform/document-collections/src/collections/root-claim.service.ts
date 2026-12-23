import { randomUUID } from 'node:crypto';
import type { Tx } from '@offscreen/db';
import type { CollectionRepository } from './collection.repository.js';
import type { NewRoot, RootClaim } from './collection.types.js';
import { decideCreationReplay } from './root-claim.rules.js';

/** Creates a root with its genesis edition 0, or resolves the creation that already did. */
export class RootClaimService {
  constructor(private readonly collections: CollectionRepository) {}

  async claimRoot(tx: Tx, root: NewRoot, title: string): Promise<RootClaim> {
    const collectionId = randomUUID();
    // Claim the creation namespace; a concurrent identical creation waits on the unique
    // key and then falls through to the replay.
    if (!(await this.collections.insertRoot(tx, collectionId, root))) {
      return this.resolveEarlierCreation(tx, root);
    }
    await this.collections.insertGenesisEdition(tx, collectionId, title);
    return { kind: 'created', collectionId, replayed: false };
  }

  private async resolveEarlierCreation(
    tx: Tx,
    root: NewRoot,
  ): Promise<RootClaim> {
    const existing = await this.collections.findByCreation(
      tx,
      root.creatorUserId,
      root.creationOperationId,
    );
    if (existing === undefined) {
      throw new Error('Creation conflict without a stored root');
    }
    return decideCreationReplay(existing, root.creationDigest);
  }
}
