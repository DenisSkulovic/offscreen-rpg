import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAttempt, usageOperation } from './db/tables/index.js';
import {
  attemptClearanceInput,
  deliverabilityInput,
  type AttemptClearanceInput,
  type DeliverabilityInput,
} from './inputs.js';
import {
  decideAttemptClearance,
  decideDeliverability,
  type AttemptClearance,
  type Deliverability,
} from './decisions/clearance.js';
import {
  assertActive,
  denied,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

export type { AttemptClearance } from './decisions/clearance.js';

/** USG-58: whether the operation's result may be delivered: nothing of it is reserved or authorized. */
export async function deliverability(
  tx: Tx,
  fin: FinanceLock,
  input: DeliverabilityInput,
): Promise<Deliverability | Refusal> {
  assertActive(fin, tx);
  const parsed = deliverabilityInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { operationId } = parsed.data;
  const [op] = await tx
    .select({ closedAt: usageOperation.closedAt })
    .from(usageOperation)
    .where(eq(usageOperation.id, operationId));
  if (op === undefined) {
    return decideDeliverability(undefined);
  }
  const states = await tx
    .selectDistinct({ state: usageAttempt.state })
    .from(usageAttempt)
    .where(eq(usageAttempt.operationId, operationId));
  return decideDeliverability({
    closed: op.closedAt !== null,
    states: states.map(({ state }) => state),
  });
}

/** USG-56: whether one exact physical attempt is settled, and what is known of it. */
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
  return decideAttemptClearance(attempt);
}
