import { and, eq, isNull } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { usageAttempt, usageFlag, usageOperation } from './db/tables.js';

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
