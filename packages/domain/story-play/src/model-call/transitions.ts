import type { PreparedWire } from '@offscreen/models/execution';
import { lockStoryRoot } from '@offscreen/stories';
import {
  authorizeAttempt,
  financeTransaction,
  releaseAttempt,
  reserveAttempt,
} from '@offscreen/usage/composition';
import { committed, setState } from './store.js';
import { ModelCallUnacknowledged, type Call } from './types.js';

const TRANSIENT = new Set(['busy', 'transaction_failed', 'live_busy']);
const WORK_LIMIT = new Set(['attempts_exhausted', 'envelope_exceeded']);

export const workLimit = (reason: string) =>
  ({
    kind: 'failed',
    reason: WORK_LIMIT.has(reason) ? 'work_limit' : 'deadline',
  }) as const;

/** T1: reserve at the quoted amount, or only verify the stored reservation of a replay. */
export async function reserve(call: Call, wire: PreparedWire) {
  const { deps, input, row } = call;
  const replay = row.physicalAttemptKey !== null;
  const result = committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      await lockStoryRoot(tx, input.storyId);
      const reserved = await reserveAttempt(tx, fin, {
        operationId: input.operationId,
        execution: input.executorRef,
        attemptKey: row.reservationKey,
        ...input.route,
        amountMicrousd: input.quote(wire),
        ...(replay ? { expect: 'existing' as const } : {}),
      });
      if (reserved.status === 'denied' || reserved.status === 'conflict') {
        return reserved;
      }
      await setState(tx, row, row.state, {
        state: 'reserved',
        physicalAttemptKey: reserved.attemptId,
      });
      return reserved;
    }),
    'the reservation',
  );
  if (result.status === 'conflict') {
    return { kind: 'held' } as const;
  }
  if (result.status === 'denied') {
    if (TRANSIENT.has(result.reason)) {
      throw new ModelCallUnacknowledged('the reservation');
    }
    if (result.reason === 'route_mismatch') {
      // SP-203: the API admitted under a different route than this Worker's; nothing is sent.
      console.error(
        `story play: attempt ${input.attemptId} configuration fault: the reservation route ${input.route.source}/${input.route.provider}/${input.route.item} is not an allocation of its operation`,
      );
      return { kind: 'failed', reason: 'model_failure' } as const;
    }
    return result.reason === 'reservation_mismatch'
      ? ({ kind: 'held' } as const)
      : workLimit(result.reason);
  }
  return { kind: 'reserved', usageAttemptId: result.attemptId } as const;
}

/**
 * Releases a call proven unsent, exactly once; counts as done only when Usage says so (SP-67).
 * An authorized call is released on Models' proof that nothing was sent (`notSent`, USG-21).
 */
export async function release(
  call: Call,
  usageAttemptId: string,
  from: 'reserved' | 'authorized' = 'reserved',
) {
  const { deps, input, row } = call;
  const done = committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      const released = await releaseAttempt(tx, fin, {
        attemptId: usageAttemptId,
        execution: input.executorRef,
        ...(from === 'authorized' ? { notSent: true as const } : {}),
      });
      if (released.status !== 'released') {
        return false;
      }
      await setState(tx, row, from, { state: 'released' });
      return true;
    }),
    'the release',
  );
  return done;
}

/** T2: the one authorization of the one send; a refusal releases in the same transaction. */
export async function authorize(call: Call, usageAttemptId: string) {
  const { deps, input, row } = call;
  const result = committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      const request = {
        attemptId: usageAttemptId,
        execution: input.executorRef,
      };
      const granted = await authorizeAttempt(tx, fin, request);
      if (granted.status === 'authorized') {
        await setState(tx, row, 'reserved', { state: 'authorized' });
        return { kind: 'authorized' } as const;
      }
      if (granted.status !== 'denied') {
        return { kind: 'unknown' } as const;
      }
      if (TRANSIENT.has(granted.reason)) {
        return { kind: 'transient' } as const;
      }
      const released = await releaseAttempt(tx, fin, request);
      if (released.status === 'released') {
        await setState(tx, row, 'reserved', { state: 'released' });
      }
      return { kind: 'refused', reason: granted.reason } as const;
    }),
    'the authorization',
  );
  if (result.kind === 'transient') {
    throw new ModelCallUnacknowledged('the authorization');
  }
  return result;
}
