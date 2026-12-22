import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAttempt } from './db/tables/index.js';
import {
  replayedReservation,
  verifiedReservation,
  type Reservation,
} from './decisions/attempts.js';
import { lockAttempt, lockOperation, type OperationRow } from './operations.js';
import type { Conflict, Refusal } from './transaction.js';

/* Replaying a reservation: USG-18 (the same key again) and USG-57 (verify only, never allocate). */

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
  return replayedReservation(
    existing && { ...existing, attemptId: existing.id },
    call,
  );
}

/** USG-57: the stored reservation when it is still reserved and matches the call, else a refusal. Allocates nothing. */
export async function verifyExistingReservation(
  tx: Tx,
  call: Reservation,
): Promise<
  { readonly status: 'existing'; readonly attemptId: string } | Refusal
> {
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
  return verifiedReservation(
    attempt && { ...attempt, attemptId: attempt.id },
    op?.execution,
    call,
  );
}
