import { and, asc, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { iso } from './calendar.js';
import { clockTime } from './counting.js';
import { usageAttempt, usageOperation } from './db/tables/index.js';
import {
  decidePostponement,
  type Postponed,
} from './decisions/reconciliation.js';
import { decideCorrection } from './decisions/settlement.js';
import {
  claimInput,
  correctInput,
  postponeInput,
  type ClaimInput,
  type CorrectInput,
  type Mode,
  type PostponeInput,
} from './inputs.js';
import { lockAttempt } from './operations.js';
import { writeCorrection } from './settlement.js';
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
 * due to be read, the correction one leads to, when it is read again, and how much of the settled
 * money still waits for one. The caller reads the records.
 */

/**
 * USG-36: how much of the accounts' settled money, by account and mode, may still be corrected.
 * Only an estimate with a read due has a next read, for at most 24 hours (USG-68, USG-75), so the
 * index of the reads due holds all of them however long the history is.
 */
export async function readProvisional(
  db: Executor,
  accountIds: readonly string[],
): Promise<(accountId: string, mode: Mode) => bigint> {
  const { accountId, mode } = usageOperation;
  const sums = await db
    .select({
      accountId,
      mode,
      microusd: sql<string>`sum(${usageAttempt.costMicrousd})::text`,
    })
    .from(usageAttempt)
    .innerJoin(usageOperation, eq(usageOperation.id, usageAttempt.operationId))
    .where(
      and(
        inArray(accountId, [...accountIds]),
        isNotNull(usageAttempt.reconcileAfter),
      ),
    )
    .groupBy(accountId, mode);
  return (account, inMode) =>
    BigInt(
      sums.find((s) => s.accountId === account && s.mode === inMode)
        ?.microusd ?? 0,
    );
}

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
    .limit(limit);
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
  const { effectId } = attempt;
  await writeCorrection(tx, attempt, {
    ...decided,
    effectId,
    outcome: { costUsd, effectId, measurements },
  });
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
