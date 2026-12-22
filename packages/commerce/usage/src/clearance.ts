import { and, eq, isNull } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { usageAttempt, usageFlag, usageOperation } from './db/tables/index.js';
import {
  attemptClearanceInput,
  deliverabilityInput,
  type AttemptClearanceInput,
  type DeliverabilityInput,
} from './inputs.js';
import {
  decideAttemptClearance,
  decideClearance,
  decideDeliverability,
  type AttemptClearance,
  type OpenWork,
  type OperationClearance,
} from './decisions/clearance.js';
import {
  assertActive,
  denied,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

export type {
  AttemptClearance,
  ClearanceBlock,
} from './decisions/clearance.js';

/** What the operation still has open; undefined if it is missing. */
async function openWorkOf(
  db: Executor,
  operationId: string,
): Promise<OpenWork | undefined> {
  const [op] = await db
    .select({ closedAt: usageOperation.closedAt })
    .from(usageOperation)
    .where(eq(usageOperation.id, operationId));
  if (op === undefined) {
    return undefined;
  }
  const states = await db
    .selectDistinct({ state: usageAttempt.state })
    .from(usageAttempt)
    .where(eq(usageAttempt.operationId, operationId));
  const [flag] = await db
    .select({ kind: usageFlag.kind })
    .from(usageFlag)
    .innerJoin(usageAttempt, eq(usageAttempt.id, usageFlag.attemptId))
    .where(
      and(
        eq(usageAttempt.operationId, operationId),
        isNull(usageFlag.resolvedAt),
      ),
    )
    .limit(1);
  return {
    closed: op.closedAt !== null,
    states: states.map(({ state }) => state),
    flagged: flag !== undefined,
  };
}

/** USG-34: whether the operation's result may be delivered. */
export async function clearance(
  db: Executor,
  operationId: string,
): Promise<OperationClearance> {
  return decideClearance(await openWorkOf(db, operationId));
}

/**
 * USG-58: `clearance` for an operation that may still be open; it does not block on
 * `operation_open`, a missing operation is `absent` and a closed one is `closed`.
 */
export async function deliverability(
  tx: Tx,
  fin: FinanceLock,
  input: DeliverabilityInput,
): Promise<
  OperationClearance | { readonly status: 'absent' | 'closed' } | Refusal
> {
  assertActive(fin, tx);
  const parsed = deliverabilityInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  return decideDeliverability(await openWorkOf(tx, parsed.data.operationId));
}

/**
 * USG-56: whether one exact physical attempt is settled with no open flag. It is not
 * `clearance`: it reads one attempt, not the operation, and not spending eligibility.
 */
export async function attemptClearance(
  tx: Tx,
  fin: FinanceLock,
  input: AttemptClearanceInput,
): Promise<AttemptClearance | Refusal> {
  assertActive(fin, tx);
  const parsed = attemptClearanceInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { operationId, attemptKey, binding } = parsed.data;
  const [attempt] = await tx
    .select({
      attemptId: usageAttempt.id,
      state: usageAttempt.state,
      amountMicrousd: usageAttempt.amountMicrousd,
      costMicrousd: usageAttempt.costMicrousd,
      effectId: usageAttempt.effectId,
    })
    .from(usageAttempt)
    .innerJoin(usageOperation, eq(usageOperation.id, usageAttempt.operationId))
    .where(
      and(
        eq(usageAttempt.operationId, operationId),
        eq(usageAttempt.attemptKey, attemptKey),
        eq(usageOperation.execution, binding),
      ),
    );
  const [flag] = attempt
    ? await tx
        .select({ kind: usageFlag.kind })
        .from(usageFlag)
        .where(
          and(
            eq(usageFlag.attemptId, attempt.attemptId),
            isNull(usageFlag.resolvedAt),
          ),
        )
        .limit(1)
    : [];
  return decideAttemptClearance(attempt, flag !== undefined);
}
