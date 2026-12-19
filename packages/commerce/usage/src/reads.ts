import { and, eq, isNotNull, ne, sql } from 'drizzle-orm';
import type { Db, Executor } from '@offscreen/db';
import {
  usageAccount,
  usageAttempt,
  usageFlag,
  usageOperation,
  usageSettlement,
} from './db/tables.js';
import { mode as modeInput, userInput, type Mode } from './inputs.js';
import {
  heldOf,
  limitUsage,
  today,
  PLATFORM_TIME_ZONE,
  type LimitUsage,
} from './totals.js';
import { denied, type Refusal } from './transaction.js';
import { liveBusy, moneyOf } from './operations.js';
import { canonicalDecimal, parseDecimal } from './money.js';

/* Read-only views (USG-35, USG-36, USG-51). They take no lock and write nothing. */

export interface AttemptView {
  readonly attemptId: string;
  readonly attemptKey: string;
  readonly source: string;
  readonly provider: string;
  readonly item: string;
  readonly state: 'reserved' | 'authorized' | 'settled' | 'released';
  readonly amountMicrousd: bigint;
  readonly effectId: string | null;
  /** The provider's exact USD cost, once settled. */
  readonly costUsd: string | null;
  readonly costMicrousd: bigint | null;
  readonly measurements: Readonly<Record<string, number>> | null;
  /** Who booked the cost: `runtime`, or the operator who resolved it. */
  readonly settledBy: string | null;
  /** Flags still open. */
  readonly flags: readonly string[];
}

export interface OperationView {
  readonly operationId: string;
  readonly taskKey: string;
  readonly mode: Mode;
  readonly accountId: string;
  readonly actorId: string;
  readonly purpose: string;
  readonly storyId: string | null;
  readonly execution: string | null;
  readonly capMicrousd: bigint;
  readonly maxAttempts: number;
  readonly deadline: string;
  readonly openedAt: string;
  readonly closedAt: string | null;
  readonly outcome: 'delivered' | 'failed' | null;
  /** The exact sum of the settled costs, plain decimal USD. */
  readonly settledUsd: string;
  readonly settledMicrousd: bigint;
  readonly reservedMicrousd: bigint;
  readonly unreservedMicrousd: bigint;
  readonly heldMicrousd: bigint;
  /** In attempt creation order. */
  readonly attempts: readonly AttemptView[];
}

/** An operation's attempts in creation order, with their unresolved flags and who settled each. */
async function attemptsOf(
  db: Executor,
  operationId: string,
): Promise<AttemptView[]> {
  const attempts = await db
    .select()
    .from(usageAttempt)
    .where(eq(usageAttempt.operationId, operationId))
    .orderBy(usageAttempt.createdAt, usageAttempt.id);
  const flags = await db
    .select({ attemptId: usageFlag.attemptId, kind: usageFlag.kind })
    .from(usageFlag)
    .innerJoin(usageAttempt, eq(usageAttempt.id, usageFlag.attemptId))
    .where(
      and(
        eq(usageAttempt.operationId, operationId),
        sql`${usageFlag.resolvedAt} is null`,
      ),
    );
  const settlements = await db
    .selectDistinctOn([usageSettlement.attemptId], {
      attemptId: usageSettlement.attemptId,
      reporter: usageSettlement.reporter,
    })
    .from(usageSettlement)
    .innerJoin(usageAttempt, eq(usageAttempt.id, usageSettlement.attemptId))
    .where(
      and(
        eq(usageAttempt.operationId, operationId),
        eq(usageAttempt.state, 'settled'),
        ne(usageSettlement.kind, 'unknown'),
      ),
    )
    .orderBy(
      usageSettlement.attemptId,
      usageSettlement.recordedAt,
      usageSettlement.id,
    );
  return attempts.map((a) => ({
    attemptId: a.id,
    attemptKey: a.attemptKey,
    source: a.source,
    provider: a.provider,
    item: a.item,
    state: a.state,
    amountMicrousd: a.amountMicrousd,
    effectId: a.effectId,
    costUsd: a.costUsd,
    costMicrousd: a.costMicrousd,
    measurements: a.measurements ?? null,
    settledBy: settlements.find((x) => x.attemptId === a.id)?.reporter ?? null,
    flags: flags.filter((f) => f.attemptId === a.id).map((f) => f.kind),
  }));
}

/** USG-35: one operation by id or task key, with its attempts and totals. */
export async function readOperation(
  db: Executor,
  by: { readonly operationId: string } | { readonly taskKey: string },
): Promise<OperationView | undefined> {
  const [op] = await db
    .select()
    .from(usageOperation)
    .where(
      'operationId' in by
        ? eq(usageOperation.id, by.operationId)
        : eq(usageOperation.taskKey, by.taskKey),
    );
  if (op === undefined) {
    return undefined;
  }
  const attempts = await attemptsOf(db, op.id);
  // A sum always returns one row; over no attempts it is zero.
  const [usd] = await db
    .select({
      total: sql<string>`coalesce(sum(${usageAttempt.costUsd}), 0)::text`,
    })
    .from(usageAttempt)
    .where(eq(usageAttempt.operationId, op.id));
  const money = moneyOf(op);
  const unreserved = money.closed
    ? 0n
    : op.capMicrousd - op.settledMicrousd - op.reservedMicrousd;
  return {
    operationId: op.id,
    taskKey: op.taskKey,
    mode: money.mode,
    accountId: op.accountId,
    actorId: op.actorId,
    purpose: op.purpose,
    storyId: op.storyId,
    execution: op.execution,
    capMicrousd: op.capMicrousd,
    maxAttempts: op.maxAttempts,
    deadline: op.deadline,
    openedAt: op.openedAt,
    closedAt: op.closedAt,
    outcome: money.outcome,
    settledUsd: canonicalDecimal(parseDecimal(usd?.total ?? '0')),
    settledMicrousd: op.settledMicrousd,
    reservedMicrousd: op.reservedMicrousd,
    unreservedMicrousd: unreserved > 0n ? unreserved : 0n,
    heldMicrousd: heldOf(money),
    attempts,
  };
}

export type AccountUsage =
  | { readonly status: 'account_missing' }
  | {
      readonly status: 'account';
      readonly accountId: string;
      readonly enabled: boolean;
      readonly mode: Mode;
      /** The account's limits, then the platform's, in this mode. */
      readonly limits: readonly LimitUsage[];
      /** The account's settled cost in this mode by source, excluding failed operations. */
      readonly settledBySource: Readonly<Record<string, bigint>>;
    };

/** USG-36: an account's limits and spending in one mode, as of one moment. */
export function readAccountUsage(
  db: Db,
  input: { readonly userId: string; readonly mode: Mode },
): Promise<AccountUsage> {
  return db.transaction((tx) => accountUsage(tx, input), {
    isolationLevel: 'repeatable read',
    accessMode: 'read only',
  });
}

async function accountUsage(
  db: Executor,
  input: { readonly userId: string; readonly mode: Mode },
): Promise<AccountUsage> {
  const [account] = await db
    .select()
    .from(usageAccount)
    .where(eq(usageAccount.userId, input.userId));
  if (account === undefined) {
    return { status: 'account_missing' };
  }
  const limits = await limitUsage(db, input.mode, account.id);
  const bySource = await db
    .select({
      source: usageAttempt.source,
      settled: sql<string>`sum(${usageAttempt.costMicrousd})::text`,
    })
    .from(usageAttempt)
    .innerJoin(usageOperation, eq(usageOperation.id, usageAttempt.operationId))
    .where(
      and(
        eq(usageOperation.accountId, account.id),
        eq(usageOperation.mode, input.mode),
        isNotNull(usageAttempt.costMicrousd),
        sql`${usageOperation.outcome} is distinct from 'failed'`,
      ),
    )
    .groupBy(usageAttempt.source);
  return {
    status: 'account',
    accountId: account.id,
    enabled: account.enabled,
    mode: input.mode,
    limits: [
      ...limits.filter((l) => l.accountId !== null),
      ...limits.filter((l) => l.accountId === null),
    ],
    settledBySource: Object.fromEntries(
      bySource.map((row) => [row.source, BigInt(row.settled)]),
    ),
  };
}

export interface OperationCount {
  readonly status: 'counted';
  readonly count: number;
  /** When the current `day` window ends (USG-5). */
  readonly dayEndsAt: string;
}

/**
 * USG-51: the user's operations in `mode` opened today, not counting failed ones. Runs on
 * the caller's executor so a caller inside `financeTransaction` counts what it then opens.
 */
export async function countOperations(
  db: Executor,
  input: { readonly userId: string; readonly mode: Mode },
): Promise<OperationCount | Refusal> {
  if (
    !userInput.safeParse(input.userId).success ||
    !modeInput.safeParse(input.mode).success
  ) {
    return denied('invalid_input');
  }
  const { rows } = await db.execute<{
    count: number;
    day_ends_at: Date | string;
  }>(sql`
    select
      (select count(*)::int from ${usageOperation} o
        join ${usageAccount} a on a.id = o.account_id
        where a.user_id = ${input.userId} and o.mode = ${input.mode}
          and o.opened_day = ${today} and o.outcome is distinct from 'failed') as count,
      ((${today} + 1)::timestamp at time zone ${PLATFORM_TIME_ZONE}) as day_ends_at`);
  const [row] = rows;
  if (row === undefined) {
    throw new Error('the operation count returned no row');
  }
  return {
    status: 'counted',
    count: row.count,
    dayEndsAt: new Date(row.day_ends_at).toISOString(),
  };
}

/** USG-59: whether the live restriction of USG-50 is held now. Writes nothing, takes no lock. */
export async function liveHeld(
  db: Executor,
): Promise<{ readonly status: 'held' | 'free' }> {
  const held =
    (await liveBusy(db, 'operation')) || (await liveBusy(db, 'call'));
  return { status: held ? 'held' : 'free' };
}
