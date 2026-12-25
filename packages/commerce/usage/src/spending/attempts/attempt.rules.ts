import type {
  AllocationMoney,
  Route,
} from '../../allowance/meters/meter.rules.js';
import type { AttemptState } from '../../db/tables/column.table.js';
import { conflict, refused } from '../../transaction/refusal.rules.js';
import type {
  Conflict,
  Refusal,
  RefusalCode,
} from '../../transaction/refusal.rules.js';
import { spendingRefusal } from '../operations/operation.rules.js';
import type {
  Decided,
  SpendingOperation,
} from '../operations/operation.rules.js';
import type { reserveInput } from './attempt.schema.js';

export type Reservation = ReturnType<typeof reserveInput.parse>;

/** What the clearance of one attempt is decided from. */
export interface AttemptFacts {
  readonly attemptId: string;
  readonly state: AttemptState;
  /** What was reserved for the attempt. */
  readonly amountMicrousd: bigint;
  readonly costMicrousd: bigint | null;
  readonly effectId: string | null;
}

export type AttemptClearance =
  | { readonly kind: 'absent' }
  | (Pick<AttemptFacts, 'attemptId' | 'state' | 'amountMicrousd'> & {
      readonly kind: 'clear' | 'pending';
      /** The settled cost and the provider's effect identity; null until settled. */
      readonly settlement: {
        readonly costMicrousd: bigint;
        readonly effectId: string | null;
      } | null;
    });

interface ReservedCall extends Route {
  readonly attemptId: string;
  readonly state: AttemptState;
  readonly amountMicrousd: bigint;
}

interface Existing {
  readonly kind: 'existing';
  readonly attemptId: string;
}

interface ReservationFacts<Allocation extends AllocationMoney> {
  readonly op: SpendingOperation & {
    readonly attemptCount: number;
    readonly maxAttempts: number;
  };
  /** The allocation of the call's route; undefined when the operation has none. */
  readonly allocation: Allocation | undefined;
  readonly payer: RefusalCode | undefined;
  readonly amountMicrousd: bigint;
}

/** The answer the call's attempt key already has, if it was used (USG-18, USG-137). */
export function replayedReservation(
  held: ReservedCall | undefined,
  call: Reservation,
): Existing | Conflict | undefined {
  if (held === undefined) {
    return undefined;
  }
  return isSameCall(held, call)
    ? { kind: 'existing', attemptId: held.attemptId }
    : conflict;
}

/** The attempt the call expects, while it is still reserved with the same facts (USG-57, USG-138). */
export function verifiedReservation(
  held: ReservedCall | undefined,
  execution: string | null | undefined,
  call: Reservation,
): Existing | Refusal {
  return held?.state === 'reserved' &&
    execution === call.execution &&
    isSameCall(held, call)
    ? { kind: 'existing', attemptId: held.attemptId }
    : refused('reservation_mismatch');
}

/** The allocation the call's amount is reserved in, or why it cannot be (USG-16, USG-17, USG-131, USG-133). */
export function allocationToReserve<Allocation extends AllocationMoney>({
  op,
  allocation,
  payer,
  amountMicrousd,
}: ReservationFacts<Allocation>): Allocation | Refusal {
  if (allocation === undefined) {
    return refused('route_mismatch');
  }
  const refusal = spendingRefusal(op, payer);
  if (refusal !== undefined) {
    return refused(refusal);
  }
  if (op.attemptCount >= op.maxAttempts) {
    return refused('attempts_exhausted');
  }
  const unreserved =
    allocation.capMicrousd -
    allocation.settledMicrousd -
    allocation.reservedMicrousd;
  return amountMicrousd > unreserved
    ? refused('envelope_exceeded')
    : allocation;
}

/** The one transition that permits a send (USG-19, USG-139). */
export function decideAuthorization(
  attempt: { readonly state: AttemptState },
  op: SpendingOperation,
  payer: RefusalCode | undefined,
): Decided<{ readonly kind: 'authorized' | 'not_reserved' } | Refusal> {
  if (attempt.state !== 'reserved') {
    return { answer: { kind: 'not_reserved' }, write: false };
  }
  const refusal = spendingRefusal(op, payer);
  return refusal === undefined
    ? { answer: { kind: 'authorized' }, write: true }
    : { answer: refused(refusal), write: false };
}

/** An authorized attempt is released only on proof, and with no sign, of no send (USG-21, USG-145). */
export function decideRelease(
  attempt: { readonly state: AttemptState; readonly effectId: string | null },
  notSent: boolean,
): Decided<{ readonly kind: 'released' | 'not_reserved' }> {
  const unsent =
    attempt.state === 'authorized' && notSent && attempt.effectId === null;
  const releases = attempt.state === 'reserved' || unsent;
  return {
    answer: { kind: releases ? 'released' : 'not_reserved' },
    write: releases,
  };
}

/** One attempt is clear once settled (USG-203, USG-204). */
export function decideAttemptClearance(
  attempt: AttemptFacts | undefined,
): AttemptClearance {
  if (attempt === undefined) {
    return { kind: 'absent' };
  }
  const { attemptId, state, amountMicrousd, costMicrousd, effectId } = attempt;
  return {
    kind: state === 'settled' ? 'clear' : 'pending',
    attemptId,
    state,
    amountMicrousd,
    settlement: costMicrousd === null ? null : { costMicrousd, effectId },
  };
}

function isSameCall(held: ReservedCall, call: Reservation): boolean {
  return (
    held.source === call.source &&
    held.provider === call.provider &&
    held.item === call.item &&
    held.amountMicrousd === call.amountMicrousd
  );
}
