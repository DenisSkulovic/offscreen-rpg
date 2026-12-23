import type { Tx } from '@offscreen/db';
import type { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import type { OperationReceiptRepository } from '../operations/operation-receipt.repository.js';
import {
  FORBIDDEN,
  NOT_AVAILABLE,
  type Actor,
  type LockedRoot,
  type OperationResultKind,
} from '../operations/operation.types.js';
import type { OwnerWrite, OwnerWriteResult } from './collection.types.js';
import { decideOwnerReplay } from './owner-write.rules.js';

/** The receipted Owner-only write of an ordinary collection (membership, lifecycle). */
export class OwnerWriteService {
  constructor(
    private readonly locks: CollectionLockRepository,
    private readonly receipts: OperationReceiptRepository,
  ) {}

  /**
   * Order: root lock, actor membership, replay by receipt (so a retry after the actor's own
   * demotion or a retirement still resolves, DC-31), actor is Owner, then `change`, which
   * sees the locked root and either returns the result kind (recorded as the receipt) or a
   * refusal object (returned with no effect). A non-member and a missing collection are
   * indistinguishable.
   */
  async write<K extends OperationResultKind, R extends { kind: string }>(
    tx: Tx,
    actor: Actor,
    write: OwnerWrite<K>,
    change: (root: LockedRoot) => Promise<K | R>,
  ): Promise<OwnerWriteResult<K> | R> {
    const { collectionId, operationId, digest } = write;
    const root = await this.locks.lockRoot(tx, collectionId);
    if (root?.mode !== 'ordinary') {
      return NOT_AVAILABLE;
    }
    const role = await this.locks.readGrantRole(tx, collectionId, actor.userId);
    if (role === undefined) {
      return NOT_AVAILABLE;
    }
    const receipt = await this.receipts.findReceipt(
      tx,
      collectionId,
      operationId,
    );
    if (receipt !== undefined) {
      return decideOwnerReplay(receipt, digest, write.kinds);
    }
    if (role !== 'owner') {
      return FORBIDDEN;
    }
    const kind = await change(root);
    if (typeof kind !== 'string') {
      return kind;
    }
    await this.receipts.insertReceipt(tx, {
      collectionId,
      operationId,
      actor,
      action: write.action,
      digest,
      resultKind: kind,
    });
    return { kind, replayed: false };
  }
}
