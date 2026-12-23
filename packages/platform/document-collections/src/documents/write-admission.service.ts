import type { Tx } from '@offscreen/db';
import type { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import type { OperationReceiptRepository } from '../operations/operation-receipt.repository.js';
import {
  NOT_AVAILABLE,
  type GrantRole,
  type LockedRoot,
} from '../operations/operation.types.js';
import type { EditAccess, EditResult, WriteOperation } from './edit.types.js';
import type { PreparedBatch } from './changes.types.js';
import {
  decideReplay,
  isManagedRootOf,
  refuseFreshWrite,
} from './write-admission.rules.js';

/** An admitted write, a replayed edition to read back, or the final answer. */
export type Admission =
  | { readonly kind: 'admitted' }
  | { readonly kind: 'replayed'; readonly edition: number }
  | { readonly kind: 'answered'; readonly result: EditResult };

/** Locks the collection and decides whether an edition write proceeds. */
export class WriteAdmissionService {
  constructor(
    private readonly locks: CollectionLockRepository,
    private readonly receipts: OperationReceiptRepository,
  ) {}

  async admit(
    tx: Tx,
    operation: WriteOperation,
    batch: PreparedBatch,
    access: EditAccess,
  ): Promise<Admission> {
    // 1. Serialize every writer of this collection; hide absence and non-membership alike.
    const member = await this.lockWriter(tx, operation, access);
    if (member === undefined) {
      return { kind: 'answered', result: NOT_AVAILABLE };
    }
    // 2. Replay by receipt: same digest returns the stored result.
    const replay = await this.findReplay(tx, operation);
    if (replay !== undefined) {
      return replay;
    }
    // 3. Fresh authorization.
    const refusal = refuseFreshWrite({ ...member, access }, batch);
    return refusal === undefined
      ? { kind: 'admitted' }
      : { kind: 'answered', result: refusal };
  }

  private async lockWriter(
    tx: Tx,
    { collectionId, actor }: WriteOperation,
    access: EditAccess,
  ): Promise<{ root: LockedRoot; role: GrantRole | undefined } | undefined> {
    const root = await this.locks.lockRoot(tx, collectionId);
    if (root === undefined) {
      return undefined;
    }
    if (access.kind === 'managed') {
      return isManagedRootOf(root, access.scopeId)
        ? { root, role: undefined }
        : undefined;
    }
    if (root.mode !== 'ordinary') {
      return undefined;
    }
    const role = await this.locks.readGrantRole(tx, collectionId, actor.userId);
    return role === undefined ? undefined : { root, role };
  }

  private async findReplay(
    tx: Tx,
    { collectionId, operationId, digest }: WriteOperation,
  ): Promise<Admission | undefined> {
    const receipt = await this.receipts.findReceipt(
      tx,
      collectionId,
      operationId,
    );
    if (receipt === undefined) {
      return undefined;
    }
    const replay = decideReplay(receipt, digest);
    return 'edition' in replay
      ? { kind: 'replayed', edition: replay.edition }
      : { kind: 'answered', result: replay.result };
  }
}
