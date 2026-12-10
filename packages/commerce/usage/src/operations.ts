import { randomUUID } from 'node:crypto';
import { and, eq, getTableColumns, isNull, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import {
  usageAccount,
  usageAttempt,
  usageFlag,
  usageOperation,
} from './db/tables.js';
import {
  bindInput,
  closeInput,
  headroomInput,
  openInput,
  type BindInput,
  type CloseInput,
  type HeadroomInput,
  type Mode,
  type OpenInput,
} from './inputs.js';
import {
  headroomRefusal,
  moveTotals,
  today,
  type OperationMoney,
} from './totals.js';
import {
  assertActive,
  conflict,
  denied,
  type DenyReason,
  type Conflict,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/* Operations: one task's pre-authorization, from opening to clearance (USG-9 to USG-15, USG-33, USG-34). */

export type OperationRow = typeof usageOperation.$inferSelect & {
  readonly expired: boolean;
};

export const moneyOf = (op: typeof usageOperation.$inferSelect): OperationMoney => ({
  mode: op.mode as Mode,
  accountId: op.accountId,
  openedDay: op.openedDay,
  capMicrousd: op.capMicrousd,
  settledMicrousd: op.settledMicrousd,
  reservedMicrousd: op.reservedMicrousd,
  closed: op.closedAt !== null,
  outcome: op.outcome as OperationMoney['outcome'],
});

/** The operation, locked, with whether its deadline has passed. */
export async function lockOperation(
  tx: Tx,
  operationId: string,
): Promise<OperationRow | undefined> {
  const [op] = await tx
    .select({
      ...getTableColumns(usageOperation),
      expired: sql<boolean>`${usageOperation.deadline} <= now()`,
    })
    .from(usageOperation)
    .where(eq(usageOperation.id, operationId))
    .for('update');
  return op;
}

/** Why the account cannot spend, or undefined when it can. */
export async function payerRefusal(tx: Tx, accountId: string): Promise<DenyReason | undefined> {
  const [account] = await tx
    .select({ enabled: usageAccount.enabled })
    .from(usageAccount)
    .where(eq(usageAccount.id, accountId));
  if (account === undefined) {
    return 'payer_missing';
  }
  return account.enabled ? undefined : 'payer_disabled';
}

/** USG-12: whether an operation with this cap would be admitted now. Writes nothing. */
export async function checkHeadroom(
  tx: Tx,
  fin: FinanceLock,
  input: HeadroomInput,
): Promise<{ readonly status: 'ok' } | Refusal> {
  assertActive(fin, tx);
  const parsed = headroomInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { accountId, mode, amountMicrousd } = parsed.data;
  const refusal =
    (await payerRefusal(tx, accountId)) ??
    (await headroomRefusal(tx, mode, accountId, amountMicrousd));
  return refusal === undefined ? { status: 'ok' } : denied(refusal);
}

/**
 * Changes the operation's money columns and moves the running totals with them, in the
 * same transaction (USG-38). The operation must already be locked.
 */
export async function updateOperationMoney(
  tx: Tx,
  op: OperationRow,
  set: PgUpdateSetSource<typeof usageOperation>,
): Promise<void> {
  const [after] = await tx
    .update(usageOperation)
    .set(set)
    .where(eq(usageOperation.id, op.id))
    .returning();
  if (after === undefined) {
    throw new Error('the locked operation was not updated');
  }
  await moveTotals(tx, moneyOf(op), moneyOf(after));
}

/**
 * USG-50: live spending runs one task and at most one possibly sent call at a time, until
 * concurrent live spending is qualified and authorized.
 */
export async function liveBusy(
  tx: Tx,
  what: 'operation' | 'call',
): Promise<boolean> {
  const { rows } = await tx.execute(
    what === 'operation'
      ? sql`select 1 from usage_operation where mode = 'live' and closed_at is null limit 1`
      : sql`select 1 from usage_attempt a join usage_operation o on o.id = a.operation_id
            where a.state = 'authorized' and o.mode = 'live' limit 1`,
  );
  return rows.length > 0;
}

type OpenFields = ReturnType<typeof openInput.parse>;

/** USG-11: whether a stored opening is the same request. */
const sameOpening = (
  existing: typeof usageOperation.$inferSelect & { readonly sameDeadline: boolean },
  open: OpenFields,
): boolean =>
  existing.mode === open.mode &&
  existing.accountId === open.accountId &&
  existing.capMicrousd === open.capMicrousd &&
  existing.maxAttempts === open.maxAttempts &&
  existing.sameDeadline &&
  existing.actorId === open.actorId &&
  existing.purpose === open.purpose &&
  existing.storyId === open.storyId;

async function insertOperation(tx: Tx, open: OpenFields, deadline: string) {
  const [op] = await tx
    .insert(usageOperation)
    .values({
      id: randomUUID(),
      taskKey: open.taskKey,
      mode: open.mode,
      accountId: open.accountId,
      capMicrousd: open.capMicrousd,
      maxAttempts: open.maxAttempts,
      deadline,
      actorId: open.actorId,
      purpose: open.purpose,
      storyId: open.storyId,
      openedDay: sql`${today}`,
      settledMicrousd: 0n,
      reservedMicrousd: 0n,
      attemptCount: 0,
    })
    .returning();
  if (op === undefined) {
    throw new Error('the operation insert returned no row');
  }
  await moveTotals(tx, undefined, moneyOf(op));
  return op;
}

/** USG-9 to USG-13: holds the whole cap against every applicable limit, or refuses. */
export async function openOperation(
  tx: Tx,
  fin: FinanceLock,
  input: OpenInput,
): Promise<
  | { readonly status: 'opened' | 'existing'; readonly operationId: string }
  | Refusal
  | Conflict
> {
  assertActive(fin, tx);
  const parsed = openInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const open = parsed.data;
  const deadline = new Date(open.deadline).toISOString();
  const [existing] = await tx
    .select({
      ...getTableColumns(usageOperation),
      sameDeadline: sql<boolean>`${usageOperation.deadline} = ${deadline}::timestamptz`,
    })
    .from(usageOperation)
    .where(eq(usageOperation.taskKey, open.taskKey));
  if (existing !== undefined) {
    return sameOpening(existing, open)
      ? { status: 'existing', operationId: existing.id }
      : conflict;
  }
  const refusal =
    (await payerRefusal(tx, open.accountId)) ??
    (await headroomRefusal(tx, open.mode, open.accountId, open.capMicrousd));
  if (refusal !== undefined) {
    return denied(refusal);
  }
  if (open.mode === 'live' && (await liveBusy(tx, 'operation'))) {
    return denied('live_busy');
  }
  const op = await insertOperation(tx, open, deadline);
  return { status: 'opened', operationId: op.id };
}

/** USG-14: binds an open operation to one execution, once. */
export async function bindExecution(
  tx: Tx,
  fin: FinanceLock,
  input: BindInput,
): Promise<{ readonly status: 'bound' } | Refusal | Conflict> {
  assertActive(fin, tx);
  const parsed = bindInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { operationId, execution } = parsed.data;
  const op = await lockOperation(tx, operationId);
  if (op === undefined) {
    return denied('operation_missing');
  }
  if (op.execution !== null) {
    return op.execution === execution ? { status: 'bound' } : conflict;
  }
  if (op.closedAt !== null) {
    return denied('operation_closed');
  }
  await tx
    .update(usageOperation)
    .set({ execution })
    .where(eq(usageOperation.id, operationId));
  return { status: 'bound' };
}

/** USG-33: closes an open operation, releasing what was never sent. */
export async function closeOperation(
  tx: Tx,
  fin: FinanceLock,
  input: CloseInput,
): Promise<{ readonly status: 'closed' } | Refusal | Conflict> {
  assertActive(fin, tx);
  const parsed = closeInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { operationId, execution, outcome } = parsed.data;
  const op = await lockOperation(tx, operationId);
  if (op === undefined) {
    return denied('operation_missing');
  }
  if (op.execution !== execution) {
    return denied('execution_mismatch');
  }
  if (op.closedAt !== null) {
    return op.outcome === outcome ? { status: 'closed' } : conflict;
  }
  const released = await tx
    .update(usageAttempt)
    .set({ state: 'released', endedAt: sql`now()` })
    .where(
      and(eq(usageAttempt.operationId, operationId), eq(usageAttempt.state, 'reserved')),
    )
    .returning({ amount: usageAttempt.amountMicrousd });
  const releasedMicrousd = released.reduce((sum, row) => sum + row.amount, 0n);
  await updateOperationMoney(tx, op, {
    closedAt: sql`now()`,
    outcome,
    reservedMicrousd: op.reservedMicrousd - releasedMicrousd,
  });
  return { status: 'closed' };
}

export type ClearanceBlock =
  | 'operation_missing'
  | 'operation_open'
  | 'attempt_reserved'
  | 'attempt_authorized'
  | 'flag_unresolved';

/** USG-34: whether the operation's result may be delivered. */
export async function clearance(
  db: Executor,
  operationId: string,
): Promise<
  | { readonly status: 'clear' }
  | { readonly status: 'blocked'; readonly reasons: readonly ClearanceBlock[] }
> {
  const [op] = await db
    .select({ closedAt: usageOperation.closedAt })
    .from(usageOperation)
    .where(eq(usageOperation.id, operationId));
  if (op === undefined) {
    return { status: 'blocked', reasons: ['operation_missing'] };
  }
  const states = await db
    .selectDistinct({ state: usageAttempt.state })
    .from(usageAttempt)
    .where(eq(usageAttempt.operationId, operationId));
  const [flag] = await db
    .select({ kind: usageFlag.kind })
    .from(usageFlag)
    .innerJoin(usageAttempt, eq(usageAttempt.id, usageFlag.attemptId))
    .where(and(eq(usageAttempt.operationId, operationId), isNull(usageFlag.resolvedAt)))
    .limit(1);
  const reasons: ClearanceBlock[] = [];
  if (op.closedAt === null) {
    reasons.push('operation_open');
  }
  if (states.some(({ state }) => state === 'reserved')) {
    reasons.push('attempt_reserved');
  }
  if (states.some(({ state }) => state === 'authorized')) {
    reasons.push('attempt_authorized');
  }
  if (flag !== undefined) {
    reasons.push('flag_unresolved');
  }
  return reasons.length === 0 ? { status: 'clear' } : { status: 'blocked', reasons };
}
