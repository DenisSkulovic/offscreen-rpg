import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  usageAttempt,
  usageOperation,
  usageSettlement,
} from './db/tables/index.js';
import {
  allocationToReserve,
  decideAuthorization,
  decideRelease,
} from './decisions/attempts.js';
import { boundTo } from './decisions/operations.js';
import {
  attemptInput,
  releaseInput,
  reserveInput,
  type AttemptInput,
  type ReleaseInput,
  type ReserveInput,
} from './inputs.js';
import {
  lockAllocation,
  lockAttempt,
  lockOperation,
  readPayerRefusal,
  updateAllocation,
  type AttemptRow,
  type OperationRow,
} from './operations.js';
import {
  existingReservation,
  verifyExistingReservation,
} from './reservation-replay.js';
import {
  assertActive,
  denied,
  type Conflict,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/*
 * One provider call: reserved inside the allocation of its route, authorized once, or
 * released (USG-16 to USG-21). Settlement is in `settlement.ts`.
 */

/** The operation, when `execution` is its bound execution (USG-15). */
async function boundOperation(
  tx: Tx,
  operationId: string,
  execution: string,
): Promise<OperationRow | Refusal> {
  return boundTo(await lockOperation(tx, operationId), execution);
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
  const allocation = allocationToReserve({
    op,
    allocation: await lockAllocation(tx, op.id, call),
    payer: await readPayerRefusal(tx, op.accountId),
    amountMicrousd: call.amountMicrousd,
  });
  if ('status' in allocation) {
    return allocation;
  }
  const attemptId = randomUUID();
  await tx.insert(usageAttempt).values({
    id: attemptId,
    operationId: op.id,
    attemptKey: call.attemptKey,
    source: call.source,
    provider: call.provider,
    item: call.item,
    host: call.host ?? null,
    amountMicrousd: call.amountMicrousd,
    state: 'reserved',
  });
  await updateAllocation(tx, op, allocation, {
    reservedMicrousd: allocation.reservedMicrousd + call.amountMicrousd,
  });
  await tx
    .update(usageOperation)
    .set({ attemptCount: op.attemptCount + 1 })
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
  const decided = decideAuthorization(
    attempt,
    op,
    await readPayerRefusal(tx, op.accountId),
  );
  if (decided.write) {
    await tx
      .update(usageAttempt)
      .set({ state: 'authorized', authorizedAt: sql`now()` })
      .where(eq(usageAttempt.id, attempt.id));
  }
  return decided.answer;
}

/** Whether any outcome was reported for the attempt. */
async function wasReported(tx: Tx, attempt: AttemptRow): Promise<boolean> {
  const reports = await tx
    .select({ id: usageSettlement.id })
    .from(usageSettlement)
    .where(eq(usageSettlement.attemptId, attempt.id))
    .limit(1);
  return reports.length > 0;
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
  const decided = decideRelease(attempt, {
    notSent: input.notSent === true,
    reported: await wasReported(tx, attempt),
  });
  if (!decided.write) {
    return decided.answer;
  }
  await tx
    .update(usageAttempt)
    .set({ state: 'released', endedAt: sql`now()` })
    .where(eq(usageAttempt.id, attempt.id));
  const allocation = await lockAllocation(tx, op.id, attempt);
  if (allocation === undefined) {
    throw new Error('an attempt without its allocation');
  }
  await updateAllocation(tx, op, allocation, {
    reservedMicrousd: allocation.reservedMicrousd - attempt.amountMicrousd,
  });
  return decided.answer;
}
