import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAttempt, usageOperation, usageSettlement } from './db/tables.js';
import {
  attemptInput,
  releaseInput,
  reserveInput,
  type AttemptInput,
  type ReleaseInput,
  type ReserveInput,
} from './inputs.js';
import {
  liveBusy,
  lockOperation,
  payerRefusal,
  updateOperationMoney,
  type OperationRow,
} from './operations.js';
import {
  assertActive,
  conflict,
  denied,
  type DenyReason,
  type Conflict,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/*
 * One provider call: reserved inside its operation, authorized once, or released
 * (USG-16 to USG-21). Settlement is in `settlement.ts`.
 */

export type AttemptRow = typeof usageAttempt.$inferSelect;

export async function lockAttempt(
  tx: Tx,
  attemptId: string,
): Promise<AttemptRow | undefined> {
  const [attempt] = await tx
    .select()
    .from(usageAttempt)
    .where(eq(usageAttempt.id, attemptId))
    .for('update');
  return attempt;
}

/** The operation, when `execution` is its bound execution (USG-15). */
async function boundOperation(
  tx: Tx,
  operationId: string,
  execution: string,
): Promise<OperationRow | Refusal> {
  const op = await lockOperation(tx, operationId);
  if (op === undefined) {
    return denied('operation_missing');
  }
  return op.execution === execution ? op : denied('execution_mismatch');
}

/** Why the operation cannot take a new reservation or authorization, if it cannot. */
async function spendingRefusal(
  tx: Tx,
  op: OperationRow,
): Promise<DenyReason | undefined> {
  if (op.closedAt !== null) {
    return 'operation_closed';
  }
  if (op.expired) {
    return 'operation_expired';
  }
  return payerRefusal(tx, op.accountId);
}

type Reservation = ReturnType<typeof reserveInput.parse>;

/** USG-18: the earlier reservation under this attempt key, if there is one. */
async function existingReservation(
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

/** USG-17: why the operation cannot reserve `amount` for one more call, if it cannot. */
async function reservationRefusal(
  tx: Tx,
  op: OperationRow,
  amount: bigint,
): Promise<DenyReason | undefined> {
  const refusal = await spendingRefusal(tx, op);
  if (refusal !== undefined) {
    return refusal;
  }
  if (op.attemptCount >= op.maxAttempts) {
    return 'attempts_exhausted';
  }
  const unreserved = op.capMicrousd - op.settledMicrousd - op.reservedMicrousd;
  return amount > unreserved ? 'envelope_exceeded' : undefined;
}

/** Whether the attempt is still reserved with the call's original facts. */
const sameReservation = (attempt: AttemptRow, call: Reservation): boolean =>
  attempt.state === 'reserved' &&
  attempt.source === call.source &&
  attempt.provider === call.provider &&
  attempt.item === call.item &&
  attempt.amountMicrousd === call.amountMicrousd;

/** USG-57: the stored reservation when it is still reserved and matches the call, else a refusal. Allocates nothing. */
async function verifyExistingReservation(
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

/** USG-16 to USG-18, USG-57: reserves the quoted amount for one provider call. */
export async function reserveAttempt(
  tx: Tx,
  fin: FinanceLock,
  input: ReserveInput,
): Promise<
  | { readonly status: 'reserved' | 'existing'; readonly attemptId: string }
  | Refusal
  | Conflict
> {
  assertActive(fin, tx);
  const parsed = reserveInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const call = parsed.data;
  if (call.expect === 'existing') {
    return verifyExistingReservation(tx, call);
  }
  const op = await boundOperation(tx, call.operationId, call.execution);
  if ('status' in op) {
    return op;
  }
  const existing = await existingReservation(tx, op, call);
  if (existing !== undefined) {
    return existing;
  }
  const refusal = await reservationRefusal(tx, op, call.amountMicrousd);
  if (refusal !== undefined) {
    return denied(refusal);
  }
  const attemptId = randomUUID();
  await tx.insert(usageAttempt).values({
    id: attemptId,
    operationId: op.id,
    attemptKey: call.attemptKey,
    source: call.source,
    provider: call.provider,
    item: call.item,
    amountMicrousd: call.amountMicrousd,
    state: 'reserved',
  });
  await tx
    .update(usageOperation)
    .set({
      reservedMicrousd: op.reservedMicrousd + call.amountMicrousd,
      attemptCount: op.attemptCount + 1,
    })
    .where(eq(usageOperation.id, op.id));
  return { status: 'reserved', attemptId };
}

/** The attempt and its bound operation, or why the caller may not act on them. */
async function ownAttempt(
  tx: Tx,
  input: AttemptInput | ReleaseInput,
  schema: typeof attemptInput | typeof releaseInput = attemptInput,
): Promise<{ attempt: AttemptRow; op: OperationRow } | Refusal> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const attempt = await lockAttempt(tx, parsed.data.attemptId);
  if (attempt === undefined) {
    return denied('attempt_missing');
  }
  const op = await boundOperation(
    tx,
    attempt.operationId,
    parsed.data.execution,
  );
  return 'status' in op ? op : { attempt, op };
}

/** USG-19, USG-20: the one transition that permits a send. */
export async function authorizeAttempt(
  tx: Tx,
  fin: FinanceLock,
  input: AttemptInput,
): Promise<{ readonly status: 'authorized' | 'not_reserved' } | Refusal> {
  assertActive(fin, tx);
  const owned = await ownAttempt(tx, input);
  if ('status' in owned) {
    return owned;
  }
  const { attempt, op } = owned;
  if (attempt.state !== 'reserved') {
    return { status: 'not_reserved' };
  }
  const refusal = await spendingRefusal(tx, op);
  if (refusal !== undefined) {
    return denied(refusal);
  }
  if (op.mode === 'live' && (await liveBusy(tx, 'call'))) {
    return denied('live_busy');
  }
  await tx
    .update(usageAttempt)
    .set({ state: 'authorized', authorizedAt: sql`now()` })
    .where(eq(usageAttempt.id, attempt.id));
  return { status: 'authorized' };
}

/** Whether Usage holds any sign that the attempt's request was sent (USG-21). */
async function showsSend(tx: Tx, attempt: AttemptRow): Promise<boolean> {
  const reports = await tx
    .select({ id: usageSettlement.id })
    .from(usageSettlement)
    .where(eq(usageSettlement.attemptId, attempt.id))
    .limit(1);
  return attempt.effectId !== null || reports.length > 0;
}

/** USG-21: returns an attempt's amount to its operation; an authorized one only on proof it was not sent. */
export async function releaseAttempt(
  tx: Tx,
  fin: FinanceLock,
  input: ReleaseInput,
): Promise<{ readonly status: 'released' | 'not_reserved' } | Refusal> {
  assertActive(fin, tx);
  const owned = await ownAttempt(tx, input, releaseInput);
  if ('status' in owned) {
    return owned;
  }
  const { attempt, op } = owned;
  const releasable =
    attempt.state === 'reserved' ||
    (attempt.state === 'authorized' &&
      input.notSent === true &&
      !(await showsSend(tx, attempt)));
  if (!releasable) {
    return { status: 'not_reserved' };
  }
  await tx
    .update(usageAttempt)
    .set({ state: 'released', endedAt: sql`now()` })
    .where(eq(usageAttempt.id, attempt.id));
  await updateOperationMoney(tx, op, {
    reservedMicrousd: op.reservedMicrousd - attempt.amountMicrousd,
  });
  return { status: 'released' };
}
