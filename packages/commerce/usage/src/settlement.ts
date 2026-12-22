import { randomUUID } from 'node:crypto';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAttempt, usageSettlement } from './db/tables/index.js';
import {
  basisOf,
  costOf,
  decideEffect,
  decideSettlement,
  type SettlementDecision,
  type SettlementWarning,
} from './decisions/settlement.js';
import {
  effectInput,
  settleInput,
  type EffectInput,
  type Outcome,
  type SettleInput,
} from './inputs.js';
import {
  lockAllocation,
  lockAttempt,
  lockOperation,
  type AttemptRow,
  updateAllocation,
} from './operations.js';
import {
  assertActive,
  denied,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/*
 * The outcome of an authorized provider call: the identity of its effect, then its cost, reported
 * or estimated (USG-22 to USG-29).
 */

export interface Settled {
  readonly status: 'settled';
  readonly warnings: readonly SettlementWarning[];
}

/** USG-26: whether another attempt of the same provider already holds this effect identity. */
async function effectClaimed(
  tx: Tx,
  attempt: AttemptRow,
  effectId: string,
): Promise<boolean> {
  const [claimed] = await tx
    .select({ id: usageAttempt.id })
    .from(usageAttempt)
    .where(
      and(
        eq(usageAttempt.provider, attempt.provider),
        eq(usageAttempt.effectId, effectId),
        ne(usageAttempt.id, attempt.id),
      ),
    );
  return claimed !== undefined;
}

type Decided<K extends SettlementDecision['kind']> = Extract<
  SettlementDecision,
  { kind: K }
>;

/** Appends what moved an attempt's money to its settlement record (USG-39, USG-40). */
async function recordEntry(
  tx: Tx,
  attemptId: string,
  outcome: Outcome,
  entry: { readonly seq: number; readonly deltaMicrousd: bigint },
): Promise<void> {
  await tx.insert(usageSettlement).values({
    id: randomUUID(),
    attemptId,
    reporter: 'runtime',
    ...entry,
    effectId: outcome.effectId,
    costUsd: costOf(outcome),
    basis: basisOf(outcome),
    measurements: outcome.measurements ?? null,
    priceList: outcome.priceList ?? null,
  });
}

/**
 * USG-74: replaces an estimated cost with the reported one and moves every total by the difference.
 * The one way a settled cost changes, whether the figure comes from the provider's record or in a
 * report (USG-27).
 */
export async function writeCorrection(
  tx: Tx,
  attempt: AttemptRow,
  decided: Omit<Decided<'corrected'>, 'kind' | 'warnings'>,
): Promise<void> {
  const { outcome, effectId, costUsd, costMicrousd, deltaMicrousd } = decided;
  const op = await lockOperation(tx, attempt.operationId);
  const allocation = await lockAllocation(tx, attempt.operationId, attempt);
  if (op === undefined || allocation === undefined) {
    throw new Error('an attempt without its operation or allocation');
  }
  await tx
    .update(usageAttempt)
    .set({
      effectId,
      costUsd,
      costMicrousd,
      costBasis: 'reported',
      reconcileAfter: null,
      ...(outcome.measurements && { measurements: outcome.measurements }),
    })
    .where(eq(usageAttempt.id, attempt.id));
  await updateAllocation(tx, op, allocation, {
    settledMicrousd: allocation.settledMicrousd + deltaMicrousd,
  });
  // A reported cost never changes, so an attempt has one correction, after its charge.
  await recordEntry(tx, attempt.id, outcome, { seq: 2, deltaMicrousd });
}

/** USG-22, USG-25: books the cost and returns the rest of the reservation. */
async function writeBooked(
  tx: Tx,
  attempt: AttemptRow,
  decided: Decided<'booked'>,
): Promise<void> {
  const { outcome, effectId, costUsd, costMicrousd, costBasis } = decided;
  const op = await lockOperation(tx, attempt.operationId);
  if (op === undefined) {
    throw new Error('an attempt without its operation');
  }
  await tx
    .update(usageAttempt)
    .set({
      state: 'settled',
      effectId,
      costUsd,
      costMicrousd,
      measurements: outcome.measurements ?? null,
      costBasis,
      reconcileAfter: decided.readAgain ? sql`now()` : null,
      endedAt: sql`now()`,
    })
    .where(eq(usageAttempt.id, attempt.id));
  const allocation = await lockAllocation(tx, op.id, attempt);
  if (allocation === undefined) {
    throw new Error('an attempt without its allocation');
  }
  await updateAllocation(tx, op, allocation, {
    settledMicrousd: allocation.settledMicrousd + costMicrousd,
    reservedMicrousd: allocation.reservedMicrousd - attempt.amountMicrousd,
  });
  await recordEntry(tx, attempt.id, outcome, {
    seq: 1,
    deltaMicrousd: costMicrousd,
  });
}

/** USG-22 to USG-29: what a provider call cost. */
export async function settleAttempt(
  tx: Tx,
  fin: FinanceLock,
  input: SettleInput,
): Promise<Settled | Refusal> {
  assertActive(fin, tx);
  const parsed = settleInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { attemptId, outcome } = parsed.data;
  const attempt = await lockAttempt(tx, attemptId);
  if (attempt === undefined) {
    return denied('attempt_missing');
  }
  const decided = decideSettlement(
    attempt,
    outcome,
    outcome.effectId !== null &&
      (await effectClaimed(tx, attempt, outcome.effectId)),
  );
  if (decided.kind === 'refused') {
    return denied(decided.reason);
  }
  if (decided.kind === 'booked') {
    await writeBooked(tx, attempt, decided);
  } else if (decided.kind === 'corrected') {
    await writeCorrection(tx, attempt, decided);
  } else if (decided.learnedEffectId !== null) {
    await tx
      .update(usageAttempt)
      .set({ effectId: decided.learnedEffectId, reconcileAfter: sql`now()` })
      .where(eq(usageAttempt.id, attempt.id));
  }
  return { status: 'settled', warnings: decided.warnings };
}

/** USG-24: the provider's identity for a call's effect, before its cost is known. */
export async function recordEffect(
  tx: Tx,
  fin: FinanceLock,
  input: EffectInput,
): Promise<{ readonly status: 'recorded' | 'claimed' } | Refusal> {
  assertActive(fin, tx);
  const parsed = effectInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { attemptId, effectId } = parsed.data;
  const attempt = await lockAttempt(tx, attemptId);
  if (attempt === undefined) {
    return denied('attempt_missing');
  }
  const decided = decideEffect(
    attempt,
    await effectClaimed(tx, attempt, effectId),
  );
  if (decided.write) {
    await tx
      .update(usageAttempt)
      .set({ effectId })
      .where(eq(usageAttempt.id, attempt.id));
  }
  return decided.answer;
}
