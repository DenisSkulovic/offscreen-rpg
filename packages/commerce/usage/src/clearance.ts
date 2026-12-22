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

type OperationClearance =
  | { readonly status: 'clear' }
  | { readonly status: 'blocked'; readonly reasons: readonly ClearanceBlock[] };

/** The reasons that hold an operation's result back, in one read; null if it is missing. */
async function readBlocks(
  db: Executor,
  operationId: string,
): Promise<{ closed: boolean; blocks: ClearanceBlock[] } | null> {
  const [op] = await db
    .select({ closedAt: usageOperation.closedAt })
    .from(usageOperation)
    .where(eq(usageOperation.id, operationId));
  if (op === undefined) {
    return null;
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
  const blocks: ClearanceBlock[] = [];
  if (states.some(({ state }) => state === 'reserved')) {
    blocks.push('attempt_reserved');
  }
  if (states.some(({ state }) => state === 'authorized')) {
    blocks.push('attempt_authorized');
  }
  if (flag !== undefined) {
    blocks.push('flag_unresolved');
  }
  return { closed: op.closedAt !== null, blocks };
}

const answer = (reasons: ClearanceBlock[]): OperationClearance =>
  reasons.length === 0 ? { status: 'clear' } : { status: 'blocked', reasons };

/** USG-34: whether the operation's result may be delivered. */
export async function clearance(
  db: Executor,
  operationId: string,
): Promise<OperationClearance> {
  const read = await readBlocks(db, operationId);
  if (read === null) {
    return { status: 'blocked', reasons: ['operation_missing'] };
  }
  return answer(read.closed ? read.blocks : ['operation_open', ...read.blocks]);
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
  const read = await readBlocks(tx, parsed.data.operationId);
  if (read === null) {
    return { status: 'absent' };
  }
  return read.closed ? { status: 'closed' } : answer(read.blocks);
}

export type AttemptClearance =
  | { readonly status: 'absent' }
  | {
      readonly status: 'clear' | 'pending' | 'flagged';
      readonly attemptId: string;
      readonly state: typeof usageAttempt.$inferSelect.state;
      /** What was reserved for the attempt. */
      readonly amountMicrousd: bigint;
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
    amountMicrousd: attempt.amountMicrousd,
    settlement:
      attempt.costMicrousd === null
        ? null
        : { costMicrousd: attempt.costMicrousd, effectId: attempt.effectId },
  };
}
