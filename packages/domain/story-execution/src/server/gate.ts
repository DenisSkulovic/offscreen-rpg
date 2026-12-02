/**
 * First native gate (CONTRACT section 3; SCHEMA section 3 step 4; CONSTRUCTION 2.2). Read-only
 * managed transaction using the shared locks: immutable origin and prior-reservation
 * predicates first (lockNative), then live guards and the exact executing phase. A pending
 * unbound gate is refused (`pending-binding`, retryable only for gate) and never authorizes
 * anything; an unreserved native Run refuses `unreserved-native`. No write, no native call.
 */
import type { Database } from '@offscreen/db';
import type { LocalId } from '../contracts/identity.js';
import type { NativeOrigin, OpRef } from './dispatch-types.js';
import { CustodyRefusal } from './errors.js';
import { requireFresh } from './lock.js';
import type { Locks } from './lock.js';
import { storyExecutionPolicies } from './policy.js';

export type GateDeps = Readonly<{
  database: Pick<Database, 'transaction'>;
  locks: Locks;
}>;

export async function gate(
  deps: GateDeps,
  ref: OpRef,
  origin: NativeOrigin,
): Promise<OpRef> {
  if (typeof ref !== 'object' || ref === null) {
    throw new CustodyRefusal('invalid-input');
  }
  if (typeof origin !== 'object' || origin === null) {
    throw new CustodyRefusal('provenance');
  }
  const { operationId, missionId } = ref;
  return deps.database.transaction(
    storyExecutionPolicies.gate,
    async (tx): Promise<OpRef> => {
      // lockNative throws for every unbound context (pending-binding / unreserved-native /
      // provenance); only a bound exact origin with the prior reservation returns.
      const locked = await deps.locks.lockNative(
        tx,
        { operationId, missionId },
        'gate',
        origin,
        'gate',
      );
      requireFresh(locked, 'executing');
      return Object.freeze({
        operationId: locked.row.operationId as LocalId,
        missionId: locked.row.missionId as LocalId,
      });
    },
  );
}
