import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  usageAccount,
  usageAllocation,
  usageAttempt,
  usageOperation,
} from './db/tables/index.js';
import {
  bindInput,
  closeInput,
  type BindInput,
  type CloseInput,
} from './inputs.js';
import {
  moveMeters,
  positionOf,
  type OperationState,
  type Route,
} from './meters.js';
import {
  assertActive,
  conflict,
  denied,
  type DenyReason,
  type Conflict,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/* Operations: one task's pre-authorization, from binding to clearance (USG-14, USG-15, USG-33, USG-34). Opening is in admission.ts. */

export type OperationRow = typeof usageOperation.$inferSelect & {
  readonly expired: boolean;
};

export type AllocationRow = typeof usageAllocation.$inferSelect;
export type AttemptRow = typeof usageAttempt.$inferSelect;

/** The attempt, locked, or undefined when there is none. */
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

export const stateOf = (op: {
  readonly closedAt: string | null;
  readonly outcome: 'delivered' | 'failed' | null;
}): OperationState => ({ closed: op.closedAt !== null, outcome: op.outcome });

/** The operation's allocation of this route, locked, or undefined when the route was not admitted. */
export async function lockAllocation(
  tx: Tx,
  operationId: string,
  route: Route,
): Promise<AllocationRow | undefined> {
  const [allocation] = await tx
    .select()
    .from(usageAllocation)
    .where(
      and(
        eq(usageAllocation.operationId, operationId),
        eq(usageAllocation.source, route.source),
        eq(usageAllocation.provider, route.provider),
        eq(usageAllocation.item, route.item),
      ),
    )
    .for('update');
  return allocation;
}

/**
 * Changes one allocation's money and moves the meters with it, in the same transaction
 * (USG-38). The operation must already be locked.
 */
export async function updateAllocation(
  tx: Tx,
  op: OperationRow,
  before: AllocationRow,
  set: { settledMicrousd?: bigint; reservedMicrousd?: bigint },
): Promise<AllocationRow> {
  const [after] = await tx
    .update(usageAllocation)
    .set(set)
    .where(
      and(
        eq(usageAllocation.operationId, before.operationId),
        eq(usageAllocation.source, before.source),
        eq(usageAllocation.provider, before.provider),
        eq(usageAllocation.item, before.item),
      ),
    )
    .returning();
  if (after === undefined) {
    throw new Error('the locked allocation was not updated');
  }
  await moveMeters(tx, {
    op,
    route: after,
    before: positionOf(stateOf(op), before),
    after: positionOf(stateOf(op), after),
  });
  return after;
}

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
export async function payerRefusal(
  tx: Tx,
  accountId: string,
): Promise<DenyReason | undefined> {
  const [account] = await tx
    .select({ enabled: usageAccount.enabled })
    .from(usageAccount)
    .where(eq(usageAccount.id, accountId));
  if (account === undefined) {
    return 'payer_missing';
  }
  return account.enabled ? undefined : 'payer_disabled';
}

/**
 * USG-50: live spending runs one task and at most one possibly sent call at a time, until
 * concurrent live spending is qualified and authorized.
 */
export async function liveBusy(
  tx: Executor,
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

/** Releases every reserved attempt of the operation and returns what each one held. */
function releaseReserved(tx: Tx, operationId: string) {
  return tx
    .update(usageAttempt)
    .set({ state: 'released', endedAt: sql`now()` })
    .where(
      and(
        eq(usageAttempt.operationId, operationId),
        eq(usageAttempt.state, 'reserved'),
      ),
    )
    .returning({
      source: usageAttempt.source,
      provider: usageAttempt.provider,
      item: usageAttempt.item,
      amount: usageAttempt.amountMicrousd,
    });
}

/** Takes the released attempts of this allocation's route out of its reserved amount. */
async function returnToAllocation(
  tx: Tx,
  allocation: AllocationRow,
  released: readonly (Route & { amount: bigint })[],
): Promise<AllocationRow> {
  const amount = released
    .filter(
      (r) =>
        r.source === allocation.source &&
        r.provider === allocation.provider &&
        r.item === allocation.item,
    )
    .reduce((sum, r) => sum + r.amount, 0n);
  if (amount === 0n) {
    return allocation;
  }
  const [after] = await tx
    .update(usageAllocation)
    .set({ reservedMicrousd: allocation.reservedMicrousd - amount })
    .where(
      and(
        eq(usageAllocation.operationId, allocation.operationId),
        eq(usageAllocation.source, allocation.source),
        eq(usageAllocation.provider, allocation.provider),
        eq(usageAllocation.item, allocation.item),
      ),
    )
    .returning();
  if (after === undefined) {
    throw new Error('the locked allocation was not updated');
  }
  return after;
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
  const released = await releaseReserved(tx, operationId);
  const allocations = await tx
    .select()
    .from(usageAllocation)
    .where(eq(usageAllocation.operationId, operationId))
    .for('update');
  const [closed] = await tx
    .update(usageOperation)
    .set({ closedAt: sql`now()`, outcome })
    .where(eq(usageOperation.id, operationId))
    .returning();
  if (closed === undefined) {
    throw new Error('the locked operation was not updated');
  }
  for (const before of allocations) {
    const after = await returnToAllocation(tx, before, released);
    await moveMeters(tx, {
      op: closed,
      route: before,
      before: positionOf(stateOf(op), before),
      after: positionOf(stateOf(closed), after),
    });
  }
  return { status: 'closed' };
}
