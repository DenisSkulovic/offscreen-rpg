import { and, eq, ne, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAttempt, usageFlag } from './db/tables/index.js';
import {
  decideSettlement,
  type SettlementDecision,
} from './decisions/settlement.js';
import {
  openFlags,
  raiseFlag,
  recordReport,
  type Flag,
  type Report,
} from './settlement-record.js';
import {
  resolveInput,
  settleInput,
  type ResolveInput,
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

/** USG-27: a report about a settled attempt adds an identity or a record, never a cost. */
async function writeKept(
  tx: Tx,
  attempt: AttemptRow,
  decided: Decided<'kept'>,
  report: Report,
): Promise<Settled> {
  if (decided.learnedEffectId !== null) {
    await tx
      .update(usageAttempt)
      .set({ effectId: decided.learnedEffectId, reconcileAfter: sql`now()` })
      .where(eq(usageAttempt.id, attempt.id));
  }
  if (decided.recordReport) {
    await recordReport(tx, attempt.id, report);
  }
  if (decided.amountConflict) {
    await raiseFlag(tx, attempt.id, 'amount_conflict');
  }
  return answer(tx, attempt.id, 'settled');
}

/**
 * USG-74: replaces an estimated cost with the reported one and moves every total by the difference.
 * The one way a settled cost changes, whether the figure comes from the provider's record or in a
 * report (USG-27).
 */
export async function writeCorrection(
  tx: Tx,
  attempt: AttemptRow,
  decided: Omit<Decided<'corrected'>, 'kind'>,
  report: Omit<Report, 'outcome'>,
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
  await recordReport(
    tx,
    attempt.id,
    { ...report, outcome },
    { seq: 2, deltaMicrousd },
  );
}

/** USG-24: an unknown outcome keeps the whole reservation held and flags it. */
async function writeHeld(
  tx: Tx,
  attempt: AttemptRow,
  { effectId }: Decided<'held'>,
  report: Report,
): Promise<Settled> {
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
async function writeBooked(
  tx: Tx,
  attempt: AttemptRow,
  decided: Decided<'booked'>,
  report: Report,
): Promise<Settled> {
  const { effectId, costUsd, costMicrousd, costBasis } = decided;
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
      measurements: decided.outcome.measurements ?? null,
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
  await recordReport(tx, attempt.id, report, {
    seq: 1,
    deltaMicrousd: costMicrousd,
  });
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
  if (decided.overrun) {
    await raiseFlag(tx, attempt.id, 'overrun');
  }
  return answer(tx, attempt.id, 'settled');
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
  const effectId = outcome.effectId ?? null;
  const decided = decideSettlement(
    attempt,
    outcome,
    effectId !== null && (await effectClaimed(tx, attempt, effectId)),
  );
  switch (decided.kind) {
    case 'refused':
      return denied(decided.reason);
    case 'kept':
      return writeKept(tx, attempt, decided, report);
    case 'corrected':
      await writeCorrection(tx, attempt, decided, report);
      return answer(tx, attempt.id, 'settled');
    case 'held':
      return writeHeld(tx, attempt, decided, {
        ...report,
        outcome: decided.outcome,
      });
    case 'booked':
      return writeBooked(tx, attempt, decided, {
        ...report,
        outcome: decided.outcome,
      });
  }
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

export { acknowledgeFlag } from './settlement-record.js';

/** USG-24: not built. */
export function recordEffect(
  _tx: Tx,
  _fin: FinanceLock,
  _input: { readonly attemptId: string; readonly effectId: string },
): Promise<{ readonly status: 'recorded' | 'claimed' } | Refusal> {
  return Promise.reject(new Error('not built'));
}
