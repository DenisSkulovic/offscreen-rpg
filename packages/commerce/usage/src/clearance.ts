import { and, eq, isNull } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { usageAttempt, usageFlag, usageOperation } from './db/tables.js';
import { attemptClearanceInput, type AttemptClearanceInput } from './inputs.js';
import {
  assertActive,
  denied,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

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
    .where(
      and(
        eq(usageAttempt.operationId, operationId),
        isNull(usageFlag.resolvedAt),
      ),
    )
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
  return reasons.length === 0
    ? { status: 'clear' }
    : { status: 'blocked', reasons };
}

export type AttemptClearance =
  | { readonly status: 'absent' }
  | {
      readonly status: 'clear' | 'pending' | 'flagged';
      readonly attemptId: string;
      readonly state: typeof usageAttempt.$inferSelect.state;
      /** The settled cost and the provider's effect identity; null until settled. */
      readonly settlement: {
        readonly costMicrousd: bigint;
        readonly effectId: string | null;
      } | null;
    };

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
      id: usageAttempt.id,
      state: usageAttempt.state,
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
  if (attempt === undefined) {
    return { status: 'absent' };
  }
  const [flag] = await tx
    .select({ kind: usageFlag.kind })
    .from(usageFlag)
    .where(
      and(eq(usageFlag.attemptId, attempt.id), isNull(usageFlag.resolvedAt)),
    )
    .limit(1);
  let status: 'clear' | 'pending' | 'flagged' = 'pending';
  if (flag !== undefined) {
    status = 'flagged';
  } else if (attempt.state === 'settled') {
    status = 'clear';
  }
  return {
    status,
    attemptId: attempt.id,
    state: attempt.state,
    settlement:
      attempt.costMicrousd === null
        ? null
        : { costMicrousd: attempt.costMicrousd, effectId: attempt.effectId },
  };
}
