import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { iso } from './calendar.js';
import { clockTime } from './counting.js';
import { usageAttempt } from './db/tables/index.js';
import {
  decideCorrection,
  decidePostponement,
  type Postponed,
} from './decisions/reconciliation.js';
import {
  claimInput,
  correctInput,
  postponeInput,
  type ClaimInput,
  type CorrectInput,
  type PostponeInput,
} from './inputs.js';
import {
  lockAllocation,
  lockAttempt,
  lockOperation,
  updateAllocation,
} from './operations.js';
import { recordReport } from './settlement-record.js';
import {
  assertActive,
  conflict,
  denied,
  type Conflict,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/*
 * Reconciling an estimated cost with the provider's record (USG-73 to USG-75): which records are
 * due to be read, the correction one leads to, and when it is read again. The caller reads them.
 */

/** An estimated attempt whose provider record is to be read. */
export interface DueReconciliation {
  readonly attemptId: string;
  readonly effectId: string;
  readonly source: string;
  readonly provider: string;
  readonly item: string;
  readonly host: string | null;
  readonly amountMicrousd: bigint;
  readonly endedAt: string;
}

/**
 * USG-73: takes the due reads, the longest due first. Usage's lock orders two claims, and the
 * second finds the first one's reads moved ahead.
 */
export async function claimReconciliations(
  tx: Tx,
  fin: FinanceLock,
  input: ClaimInput,
): Promise<
  | {
      readonly status: 'claimed';
      readonly attempts: readonly DueReconciliation[];
    }
  | Refusal
> {
  assertActive(fin, tx);
  const parsed = claimInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { provider, limit, claimSeconds } = parsed.data;
  const attempts = await tx
    .select({
      attemptId: usageAttempt.id,
      // Only an attempt with an identity has a read due (USG-68).
      effectId: sql<string>`${usageAttempt.effectId}`,
      source: usageAttempt.source,
      provider: usageAttempt.provider,
      item: usageAttempt.item,
      host: usageAttempt.host,
      amountMicrousd: usageAttempt.amountMicrousd,
      endedAt: sql<string>`${iso(sql`${usageAttempt.endedAt}`)}`,
    })
    .from(usageAttempt)
    .where(
      and(
        eq(usageAttempt.provider, provider),
        lte(usageAttempt.reconcileAfter, sql`now()`),
      ),
    )
    .orderBy(asc(usageAttempt.reconcileAfter), asc(usageAttempt.id))
    .limit(limit)
    .for('update');
  if (attempts.length > 0) {
    await tx
      .update(usageAttempt)
      .set({
        reconcileAfter: sql`now() + make_interval(secs => ${claimSeconds})`,
      })
      .where(
        inArray(
          usageAttempt.id,
          attempts.map((a) => a.attemptId),
        ),
      );
  }
  return { status: 'claimed', attempts };
}

/** USG-74: replaces an estimated cost with the one the provider reported. */
export async function correctAttempt(
  tx: Tx,
  fin: FinanceLock,
  input: CorrectInput,
): Promise<
  | {
      readonly status: 'corrected';
      readonly costMicrousd: bigint;
      readonly deltaMicrousd: bigint;
    }
  | { readonly status: 'existing' }
  | Conflict
  | Refusal
> {
  assertActive(fin, tx);
  const parsed = correctInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { attemptId, measurements } = parsed.data;
  const attempt = await lockAttempt(tx, attemptId);
  if (attempt === undefined) {
    return denied('attempt_missing');
  }
  const decided = decideCorrection(attempt, parsed.data.costUsd);
  if (decided.kind === 'refused') {
    return denied(decided.reason);
  }
  if (decided.kind !== 'corrected') {
    return decided.kind === 'conflict' ? conflict : { status: 'existing' };
  }
  const { costUsd, costMicrousd, deltaMicrousd } = decided;
  const op = await lockOperation(tx, attempt.operationId);
  const allocation = await lockAllocation(tx, attempt.operationId, attempt);
  if (op === undefined || allocation === undefined) {
    throw new Error('an attempt without its operation or allocation');
  }
  await tx
    .update(usageAttempt)
    .set({
      costUsd,
      costMicrousd,
      costBasis: 'reported',
      reconcileAfter: null,
      ...(measurements !== undefined && { measurements }),
    })
    .where(eq(usageAttempt.id, attemptId));
  await updateAllocation(tx, op, allocation, {
    settledMicrousd: allocation.settledMicrousd + deltaMicrousd,
  });
  await recordReport(
    tx,
    attemptId,
    {
      outcome: {
        kind: 'charged',
        costUsd,
        effectId: attempt.effectId,
        measurements,
      },
      reporter: 'runtime',
      reason: null,
    },
    // A reported cost never changes, so an attempt has one correction, after its charge.
    { seq: 2, deltaMicrousd },
  );
  return { status: 'corrected', costMicrousd, deltaMicrousd };
}

/** USG-75: when the record is read again, after a read that gave no cost for this attempt. */
export async function postponeReconciliation(
  tx: Tx,
  fin: FinanceLock,
  input: PostponeInput,
): Promise<Postponed | Refusal> {
  assertActive(fin, tx);
  const parsed = postponeInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const attempt = await lockAttempt(tx, parsed.data.attemptId);
  if (attempt === undefined) {
    return denied('attempt_missing');
  }
  const { answer, write } = decidePostponement(attempt, {
    now: Date.parse(await clockTime(tx)),
    otherIdentity: parsed.data.otherIdentity === true,
  });
  if (write) {
    await tx
      .update(usageAttempt)
      .set({
        reconcileAfter: answer.status === 'postponed' ? answer.readAfter : null,
      })
      .where(eq(usageAttempt.id, attempt.id));
  }
  return answer;
}
