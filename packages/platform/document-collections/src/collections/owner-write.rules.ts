import { OPERATION_CONFLICT } from '../operations/operation.types.js';
import type {
  OperationConflict,
  OperationResultKind,
  Receipt,
} from '../operations/operation.types.js';

/** A receipt replays only for the same digest and a result kind of the same action. */
export function decideOwnerReplay<K extends OperationResultKind>(
  receipt: Receipt,
  digest: string,
  kinds: readonly K[],
): { readonly kind: K; readonly replayed: true } | OperationConflict {
  const kind = kinds.find((k) => k === receipt.resultKind);
  return receipt.digest === digest && kind !== undefined
    ? { kind, replayed: true }
    : OPERATION_CONFLICT;
}
