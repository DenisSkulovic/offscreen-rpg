import { and, eq, ne, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAttempt, usageFlag } from './db/tables/index.js';
import {
  costOf,
  openFlags,
  raiseFlag,
  recordReport,
  type Flag,
  type KnownOutcome,
  type Report,
} from './settlement-record.js';
import {
  acknowledgeInput,
  resolveInput,
  settleInput,
  type AcknowledgeInput,
  type Outcome,
  type ResolveInput,
  type SettleInput,
} from './inputs.js';
import {
  canonicalDecimal,
  MAX_BIGINT,
  microusdCeil,
  parseDecimal,
} from './money.js';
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
 * The outcome of an authorized provider call: settled at its exact cost, or held with a
 * flag until it is known (USG-22 to USG-32).
 */

export interface Settled {
  readonly status: 'settled' | 'held';
  /** The attempt's flags that are still open after this call. */
  readonly flags: readonly Flag[];
}

const answer = async (
  tx: Tx,
  attemptId: string,
  status: Settled['status'],
): Promise<Settled> => ({
  status,
  flags: await openFlags(tx, attemptId),
});

const basisOf = (outcome: KnownOutcome) => outcome.basis ?? 'reported';

/** USG-68: only an estimate that the provider can be asked about is read again. */
const reconcileAfter = (basis: string, effectId: string | null) =>
  basis === 'estimated' && effectId !== null ? sql`now()` : null;

/** USG-27: an estimate only adds the identity an estimated attempt lacks. */
async function addIdentity(
  tx: Tx,
  attempt: AttemptRow,
  effectId: string | null,
): Promise<void> {
  if (
    effectId === null ||
    attempt.effectId !== null ||
    attempt.costBasis !== 'estimated' ||
    (await effectClaimed(tx, attempt, effectId))
  ) {
    return;
  }
  await tx
    .update(usageAttempt)
    .set({ effectId, reconcileAfter: sql`now()` })
    .where(eq(usageAttempt.id, attempt.id));
}

/** USG-27: a report about an attempt that is already settled changes no cost. */
async function reportOnSettled(
  tx: Tx,
  attempt: AttemptRow,
  report: Report,
): Promise<Settled> {
  const { outcome } = report;
  if (outcome.kind !== 'unknown' && basisOf(outcome) === 'estimated') {
    await addIdentity(tx, attempt, outcome.effectId);
  } else if (outcome.kind !== 'unknown') {
    const same =
      outcome.effectId === attempt.effectId &&
      attempt.costUsd !== null &&
      costOf(outcome) === canonicalDecimal(parseDecimal(attempt.costUsd));
    if (!same) {
      await recordReport(tx, attempt.id, report);
      // A reported cost against an estimate is kept, not yet applied.
      if (attempt.costBasis === 'reported') {
        await raiseFlag(tx, attempt.id, 'amount_conflict');
      }
    }
  }
  return answer(tx, attempt.id, 'settled');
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

/** USG-24: an unknown outcome keeps the whole reservation held and flags it. */
async function holdUnknown(
  tx: Tx,
  attempt: AttemptRow,
  report: Report,
): Promise<Settled> {
  const effectId = report.outcome.effectId ?? null;
  // A held attempt keeps the identity it last reported, so its charge can be found.
  if (effectId !== null) {
    await tx
      .update(usageAttempt)
      .set({ effectId })
      .where(eq(usageAttempt.id, attempt.id));
  }
  await recordReport(tx, attempt.id, report);
  await raiseFlag(tx, attempt.id, 'unknown_outcome');
  return answer(tx, attempt.id, 'held');
}

/** USG-22, USG-23, USG-25: books the exact cost and returns the rest of the reservation. */
async function book(
  tx: Tx,
  attempt: AttemptRow,
  outcome: KnownOutcome,
  report: Report,
): Promise<Settled | Refusal> {
  const costUsd = costOf(outcome);
  const costMicrousd = microusdCeil(parseDecimal(costUsd));
  if (costMicrousd > MAX_BIGINT) {
    return denied('invalid_input');
  }
  const op = await lockOperation(tx, attempt.operationId);
  if (op === undefined) {
    throw new Error('an attempt without its operation');
  }
  await tx
    .update(usageAttempt)
    .set({
      state: 'settled',
      effectId: outcome.effectId,
      costUsd,
      costMicrousd,
      measurements: outcome.measurements ?? null,
      costBasis: basisOf(outcome),
      reconcileAfter: reconcileAfter(basisOf(outcome), outcome.effectId),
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
  await recordReport(tx, attempt.id, report);
  await tx
    .update(usageFlag)
    .set({
      resolvedAt: sql`now()`,
      resolvedBy: report.reporter,
      reason: report.reason,
    })
    .where(
      and(
        eq(usageFlag.attemptId, attempt.id),
        eq(usageFlag.kind, 'unknown_outcome'),
        sql`${usageFlag.resolvedAt} is null`,
      ),
    );
  if (costMicrousd > attempt.amountMicrousd) {
    await raiseFlag(tx, attempt.id, 'overrun');
  }
  return answer(tx, attempt.id, 'settled');
}

/** USG-23, USG-28: why this report cannot settle the attempt, if it cannot. */
function settleRefusal(
  attempt: AttemptRow,
  outcome: Outcome,
): 'not_authorized' | 'evidence_required' | undefined {
  if (attempt.state !== 'authorized' && attempt.state !== 'settled') {
    return 'not_authorized';
  }
  return outcome.kind === 'not_charged' && outcome.effectId === null
    ? 'evidence_required'
    : undefined;
}

/** One report about an attempt's outcome, by the runtime or an operator. */
async function settle(
  tx: Tx,
  attemptId: string,
  report: Report,
): Promise<Settled | Refusal> {
  const { outcome } = report;
  const attempt = await lockAttempt(tx, attemptId);
  if (attempt === undefined) {
    return denied('attempt_missing');
  }
  const refusal = settleRefusal(attempt, outcome);
  if (refusal !== undefined) {
    return denied(refusal);
  }
  if (attempt.state === 'settled') {
    return reportOnSettled(tx, attempt, report);
  }
  const effectId = outcome.effectId ?? null;
  if (effectId !== null && (await effectClaimed(tx, attempt, effectId))) {
    await recordReport(tx, attemptId, report);
    await raiseFlag(tx, attemptId, 'effect_conflict');
    return answer(tx, attemptId, 'held');
  }
  return outcome.kind === 'unknown'
    ? holdUnknown(tx, attempt, report)
    : book(tx, attempt, outcome, report);
}

/** USG-22 to USG-29: the runtime's report of a provider call's outcome. */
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
  return settle(tx, parsed.data.attemptId, {
    outcome: parsed.data.outcome,
    reporter: 'runtime',
    reason: null,
  });
}

/** USG-31: an operator settles an attempt from evidence they gathered. */
export async function resolveAttempt(
  tx: Tx,
  fin: FinanceLock,
  input: ResolveInput,
): Promise<Settled | Refusal> {
  assertActive(fin, tx);
  const parsed = resolveInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { attemptId, outcome, operatorId, reason } = parsed.data;
  return settle(tx, attemptId, { outcome, reporter: operatorId, reason });
}

/** USG-32: an operator acknowledges a flag; costs and totals never change. */
export async function acknowledgeFlag(
  tx: Tx,
  fin: FinanceLock,
  input: AcknowledgeInput,
): Promise<{ readonly status: 'acknowledged' } | Refusal> {
  assertActive(fin, tx);
  const parsed = acknowledgeInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { attemptId, flag, operatorId, reason } = parsed.data;
  const updated = await tx
    .update(usageFlag)
    .set({ resolvedAt: sql`now()`, resolvedBy: operatorId, reason })
    .where(
      and(
        eq(usageFlag.attemptId, attemptId),
        eq(usageFlag.kind, flag),
        sql`${usageFlag.resolvedAt} is null`,
      ),
    )
    .returning({ kind: usageFlag.kind });
  if (updated.length === 1) {
    return { status: 'acknowledged' };
  }
  const [known] = await tx
    .select({ kind: usageFlag.kind })
    .from(usageFlag)
    .where(and(eq(usageFlag.attemptId, attemptId), eq(usageFlag.kind, flag)));
  return known === undefined
    ? denied('flag_missing')
    : { status: 'acknowledged' };
}
