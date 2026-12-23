import type { Db, Tx } from '@offscreen/db';
import {
  NOT_AVAILABLE,
  type Actor,
  type NotAvailable,
} from '../operations/operation.types.js';
import type { ReadAccessRepository } from './read-access.repository.js';
import { canRead } from './read-access.rules.js';

/**
 * A current member's read: one read-committed transaction whose first act is the shared
 * member-row lock.
 */
export class ReadAccessService {
  constructor(
    private readonly db: Db,
    private readonly access: ReadAccessRepository,
  ) {}

  readAsMember<T>(
    actor: Actor,
    collectionId: string,
    read: (tx: Tx) => Promise<T>,
  ): Promise<T | NotAvailable> {
    return this.db.transaction(async (tx) => {
      if (!(await this.admits(tx, actor, collectionId))) {
        return NOT_AVAILABLE;
      }
      return read(tx);
    });
  }

  private async admits(
    tx: Tx,
    actor: Actor,
    collectionId: string,
  ): Promise<boolean> {
    const root = await this.access.findRoot(tx, collectionId);
    if (root?.mode !== 'ordinary') {
      return false;
    }
    const role = await this.access.lockMemberRole(
      tx,
      collectionId,
      actor.userId,
    );
    return canRead(root, role);
  }
}
