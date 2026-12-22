import type { PreparedWire } from '@offscreen/models/execution';
import {
  authorizeAttempt,
  financeTransaction,
  releaseAttempt,
  reserveAttempt,
} from '@offscreen/usage/composition';
import { committed, setState } from './store.js';
import { noteRefusal } from './telemetry.js';
import { ModelCallUnacknowledged, type Call } from './types.js';

const TRANSIENT = new Set(['busy', 'transaction_failed', 'live_busy']);
const WORK_LIMIT = new Set(['attempts_exhausted', 'envelope_exceeded']);

/** How a final refusal ends the call (MEX-5). */
export const workLimit = (reason: string) => {
  const other = reason === 'operation_expired' ? 'deadline' : 'model_failure';
  return {
    kind: 'failed',
    reason: WORK_LIMIT.has(reason) ? 'work_limit' : other,
  } as const;
};

/** T1: reserve at the quoted amount, or only verify the stored reservation of a replay (MEX-5). */
export async function reserve(call: Call, wire: PreparedWire) {
  const { deps, input, row } = call;
  const replay = row.usageAttemptId !== null;
  const result = committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      await input.scope.lock(tx);
      const reserved = await reserveAttempt(tx, fin, {
        operationId: input.operationId,
        execution: input.execution,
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
        usageAttemptId: reserved.attemptId,
      });
      return reserved;
    }),
    'the reservation',
  );
  if (result.status === 'conflict') {
    return { kind: 'held' } as const;
  }
  if (result.status === 'denied') {
    noteRefusal(result.reason);
    if (TRANSIENT.has(result.reason)) {
      throw new ModelCallUnacknowledged('the reservation');
    }
    if (result.reason === 'route_mismatch') {
      // The operation's allocation does not cover this route (MEX-5): a configuration fault, nothing is sent.
      console.error(
        `model call: operation ${input.operationId} call ${String(input.ordinal)} configuration fault: the route ${input.route.source}/${input.route.provider}/${input.route.item} is not an allocation of its operation`,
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
 * Releases a call proven unsent, exactly once; counts as done only when Usage says so (MEX-8).
 * An authorized call is released on Models' proof that nothing was sent (`notSent`, USG-21).
 */
export async function release(
  call: Call,
  usageAttemptId: string,
  from: 'reserved' | 'authorized' = 'reserved',
) {
  const { deps, input } = call;
  return committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      const released = await releaseAttempt(tx, fin, {
        attemptId: usageAttemptId,
        execution: input.execution,
        ...(from === 'authorized' ? { notSent: true as const } : {}),
      });
      if (released.status !== 'released') {
        return false;
      }
      await setState(tx, call.row, from, { state: 'released' });
      return true;
    }),
    'the release',
  );
}

/**
 * T2: the one authorization of the one send. After the finance lock it takes the scope lock and asks
 * the consumer's `admit`; a refusal of either kind releases in the same transaction (MEX-6).
 */
export async function authorize(call: Call, usageAttemptId: string) {
  const { deps, input, row } = call;
  const result = committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      const request = {
        attemptId: usageAttemptId,
        execution: input.execution,
      };
      await input.scope.lock(tx);
      const admitted = await input.admit(tx);
      const granted = admitted
        ? await authorizeAttempt(tx, fin, request)
        : undefined;
      if (granted?.status === 'authorized') {
        await setState(tx, row, 'reserved', { state: 'authorized' });
        return { kind: 'authorized' } as const;
      }
      if (granted !== undefined && granted.status !== 'denied') {
        return { kind: 'unknown' } as const;
      }
      if (granted !== undefined && TRANSIENT.has(granted.reason)) {
        return { kind: 'transient' } as const;
      }
      const released = await releaseAttempt(tx, fin, request);
      if (released.status !== 'released') {
        return { kind: 'unreleased' } as const;
      }
      await setState(tx, row, 'reserved', { state: 'released' });
      return granted === undefined
        ? ({ kind: 'revoked' } as const)
        : ({ kind: 'refused', reason: granted.reason } as const);
    }),
    'the authorization',
  );
  if (result.kind === 'transient') {
    throw new ModelCallUnacknowledged('the authorization');
  }
  return result;
}
