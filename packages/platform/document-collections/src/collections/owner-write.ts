import type { Tx } from '@offscreen/db';
import { locks, operationReceipts } from '../document-collections.module.js';
import {
  FORBIDDEN,
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  type Actor,
  type Forbidden,
  type LockedRoot,
  type NotAvailable,
  type OperationAction,
  type OperationConflict,
  type OperationResultKind,
} from '../operations/operation.types.js';

export type OwnerWriteResult<K extends OperationResultKind> =
  | { readonly kind: K; readonly replayed: boolean }
  | NotAvailable
  | Forbidden
  | OperationConflict;

/**
 * The receipted Owner-only write of an ordinary collection (membership, lifecycle). Order:
 * root lock, actor membership, replay by receipt (so a retry after the actor's own demotion
 * or a retirement still resolves, DC-31), actor is Owner, then `change`, which sees the
 * locked root and either returns the result kind (recorded as the receipt) or a refusal
 * object (returned with no effect). A non-member and a missing collection are indistinguishable.
 */
export async function runOwnerWrite<
  K extends OperationResultKind,
  R extends { readonly kind: string },
>(
  tx: Tx,
  actor: Actor,
  write: {
    readonly action: OperationAction;
    readonly collectionId: string;
    readonly operationId: string;
    readonly digest: string;
    /** The result kinds this action records; a receipt of another kind conflicts. */
    readonly kinds: readonly K[];
  },
  change: (root: LockedRoot) => Promise<K | R>,
): Promise<OwnerWriteResult<K> | R> {
  const { action, collectionId, operationId, digest, kinds } = write;
  const root = await locks.lockRoot(tx, collectionId);
  if (root?.mode !== 'ordinary') {
    return NOT_AVAILABLE;
  }
  const actorRole = await locks.readGrantRole(tx, collectionId, actor.userId);
  if (actorRole === undefined) {
    return NOT_AVAILABLE;
  }
  const receipt = await operationReceipts.findReceipt(
    tx,
    collectionId,
    operationId,
  );
  if (receipt !== undefined) {
    const kind = kinds.find((k) => k === receipt.resultKind);
    return receipt.digest === digest && kind !== undefined
      ? { kind, replayed: true }
      : OPERATION_CONFLICT;
  }
  if (actorRole !== 'owner') {
    return FORBIDDEN;
  }
  const kind = await change(root);
  if (typeof kind !== 'string') {
    return kind;
  }
  await operationReceipts.insertReceipt(tx, {
    collectionId,
    operationId,
    actor,
    action,
    digest,
    resultKind: kind,
  });
  return { kind, replayed: false };
}
