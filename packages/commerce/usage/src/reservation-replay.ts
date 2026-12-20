import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAttempt } from './db/tables/index.js';
import type { reserveInput } from './inputs.js';
import {
  lockAttempt,
  lockOperation,
  type AttemptRow,
  type OperationRow,
} from './operations.js';
import {
  conflict,
  denied,
  type Conflict,
  type Refusal,
} from './transaction.js';

/* Replaying a reservation: USG-18 (the same key again) and USG-57 (verify only, never allocate). */

export type Reservation = ReturnType<typeof reserveInput.parse>;

/** USG-18: the earlier reservation under this attempt key, if there is one. */
export async function existingReservation(
  tx: Tx,
  op: OperationRow,
  call: Reservation,
): Promise<
  | { readonly status: 'existing'; readonly attemptId: string }
  | Conflict
  | undefined
> {
  const [existing] = await tx
    .select()
    .from(usageAttempt)
    .where(
      and(
        eq(usageAttempt.operationId, op.id),
        eq(usageAttempt.attemptKey, call.attemptKey),
      ),
    );
  if (existing === undefined) {
    return undefined;
  }
  const same =
    existing.source === call.source &&
    existing.provider === call.provider &&
    existing.item === call.item &&
    existing.amountMicrousd === call.amountMicrousd;
  return same ? { status: 'existing', attemptId: existing.id } : conflict;
}

/** Whether the attempt is still reserved with the call's original facts. */
const sameReservation = (attempt: AttemptRow, call: Reservation): boolean =>
  attempt.state === 'reserved' &&
  attempt.source === call.source &&
  attempt.provider === call.provider &&
  attempt.item === call.item &&
  attempt.amountMicrousd === call.amountMicrousd;

/** USG-57: the stored reservation when it is still reserved and matches the call, else a refusal. Allocates nothing. */
export async function verifyExistingReservation(
  tx: Tx,
  call: Reservation,
): Promise<
  { readonly status: 'existing'; readonly attemptId: string } | Refusal
> {
  const mismatch = denied('reservation_mismatch');
  const [found] = await tx
    .select({ id: usageAttempt.id })
    .from(usageAttempt)
    .where(
      and(
        eq(usageAttempt.operationId, call.operationId),
        eq(usageAttempt.attemptKey, call.attemptKey),
      ),
    );
  const attempt = found && (await lockAttempt(tx, found.id));
  const op = attempt && (await lockOperation(tx, attempt.operationId));
  return attempt !== undefined &&
    op?.execution === call.execution &&
    sameReservation(attempt, call)
    ? { status: 'existing', attemptId: attempt.id }
    : mismatch;
}
