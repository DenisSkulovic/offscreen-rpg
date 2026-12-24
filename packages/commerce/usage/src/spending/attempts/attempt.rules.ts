import type { reserveInput } from './attempt.schema.js';
import type {
  AllocationMoney,
  Route,
} from '../../allowance/meters/meter.rules.js';
import {
  conflict,
  denied,
  type Conflict,
  type DenyReason,
  type Refusal,
} from '../../transaction/refusal.rules.js';
import {
  spendingRefusal,
  type Decided,
  type SpendingOperation,
} from '../operations/operation.rules.js';
import type { AttemptState } from '../../db/tables/column.table.js';

/*
 * What may be done with one provider call, decided from what was read (USG-16 to USG-21, USG-57),
 * and whether it is clear (USG-56).
 */

export type Reservation = ReturnType<typeof reserveInput.parse>;

interface ReservedCall extends Route {
  readonly attemptId: string;
  readonly state: AttemptState;
  readonly amountMicrousd: bigint;
}

interface Existing {
  readonly status: 'existing';
  readonly attemptId: string;
}

const sameCall = (held: ReservedCall, call: Reservation): boolean =>
  held.source === call.source &&
  held.provider === call.provider &&
  held.item === call.item &&
  held.amountMicrousd === call.amountMicrousd;

/** USG-18: the answer the call's attempt key already has, if it was used. */
export function replayedReservation(
  held: ReservedCall | undefined,
  call: Reservation,
): Existing | Conflict | undefined {
  if (held === undefined) {
    return undefined;
  }
  return sameCall(held, call)
    ? { status: 'existing', attemptId: held.attemptId }
    : conflict;
}

/** USG-57: the attempt the call expects, while it is still reserved with the same facts. */
export function verifiedReservation(
  held: ReservedCall | undefined,
  execution: string | null | undefined,
  call: Reservation,
): Existing | Refusal {
  return held?.state === 'reserved' &&
    execution === call.execution &&
    sameCall(held, call)
    ? { status: 'existing', attemptId: held.attemptId }
    : denied('reservation_mismatch');
}

/** USG-16, USG-17: the allocation the call's amount is reserved in, or why it cannot be. */
export function allocationToReserve<Allocation extends AllocationMoney>(facts: {
  readonly op: SpendingOperation & {
    readonly attemptCount: number;
    readonly maxAttempts: number;
  };
  /** The allocation of the call's route; undefined when the operation has none. */
  readonly allocation: Allocation | undefined;
  readonly payer: DenyReason | undefined;
  readonly amountMicrousd: bigint;
}): Allocation | Refusal {
  const { op, allocation, payer, amountMicrousd } = facts;
  if (allocation === undefined) {
    return denied('route_mismatch');
  }
  const refusal = spendingRefusal(op, payer);
  if (refusal !== undefined) {
    return denied(refusal);
  }
  if (op.attemptCount >= op.maxAttempts) {
    return denied('attempts_exhausted');
  }
  const unreserved =
    allocation.capMicrousd -
    allocation.settledMicrousd -
    allocation.reservedMicrousd;
  return amountMicrousd > unreserved ? denied('envelope_exceeded') : allocation;
}

/** USG-19, USG-20: the one transition that permits a send. */
export function decideAuthorization(
  attempt: { readonly state: AttemptState },
  op: SpendingOperation,
  payer: DenyReason | undefined,
): Decided<{ readonly status: 'authorized' | 'not_reserved' } | Refusal> {
  if (attempt.state !== 'reserved') {
    return { answer: { status: 'not_reserved' }, write: false };
  }
  const refusal = spendingRefusal(op, payer);
  return refusal === undefined
    ? { answer: { status: 'authorized' }, write: true }
    : { answer: denied(refusal), write: false };
}

/** USG-21: an authorized attempt is released only on proof, and with no sign, of no send. */
export function decideRelease(
  attempt: { readonly state: AttemptState; readonly effectId: string | null },
  notSent: boolean,
): Decided<{ readonly status: 'released' | 'not_reserved' }> {
  const unsent =
    attempt.state === 'authorized' && notSent && attempt.effectId === null;
  const releases = attempt.state === 'reserved' || unsent;
  return {
    answer: { status: releases ? 'released' : 'not_reserved' },
    write: releases,
  };
}

interface AttemptFacts {
  readonly attemptId: string;
  readonly state: AttemptState;
  /** What was reserved for the attempt. */
  readonly amountMicrousd: bigint;
  readonly costMicrousd: bigint | null;
  readonly effectId: string | null;
}

export type AttemptClearance =
  | { readonly status: 'absent' }
  | (Pick<AttemptFacts, 'attemptId' | 'state' | 'amountMicrousd'> & {
      readonly status: 'clear' | 'pending';
      /** The settled cost and the provider's effect identity; null until settled. */
      readonly settlement: {
        readonly costMicrousd: bigint;
        readonly effectId: string | null;
      } | null;
    });

/** USG-56: one attempt is clear once settled. */
export function decideAttemptClearance(
  attempt: AttemptFacts | undefined,
): AttemptClearance {
  if (attempt === undefined) {
    return { status: 'absent' };
  }
  const { attemptId, state, amountMicrousd, costMicrousd, effectId } = attempt;
  return {
    status: state === 'settled' ? 'clear' : 'pending',
    attemptId,
    state,
    amountMicrousd,
    settlement: costMicrousd === null ? null : { costMicrousd, effectId },
  };
}
