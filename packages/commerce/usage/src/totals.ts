import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { usageLimit, usageTotal } from './db/tables.js';
import type { Mode } from './inputs.js';
import type { DenyReason } from './transaction.js';

/*
 * Limits and the running totals they are checked against (USG-4 to USG-8, USG-38).
 * A limit counts the settled cost in its window plus everything held in its scope; held
 * amounts live on the lifetime row, so a day's end never releases them.
 */

/** The calendar of `day` windows (USG-5). */
export const PLATFORM_TIME_ZONE = 'Europe/Vilnius';
export const today = sql`(now() at time zone ${PLATFORM_TIME_ZONE})::date`;

/** The money an operation puts into its totals. */
export interface OperationMoney {
  readonly mode: Mode;
  readonly accountId: string;
  readonly openedDay: string;
  readonly capMicrousd: bigint;
  readonly settledMicrousd: bigint;
  readonly reservedMicrousd: bigint;
  readonly closed: boolean;
  readonly outcome: 'delivered' | 'failed' | null;
}

/** Held: the reserved attempts, plus the unreserved remainder while the operation is open. */
export function heldOf(op: OperationMoney): bigint {
  if (op.closed) {
    return op.reservedMicrousd;
  }
  const unreserved = op.capMicrousd - op.settledMicrousd - op.reservedMicrousd;
  return (unreserved > 0n ? unreserved : 0n) + op.reservedMicrousd;
}

/** A failed operation's settled cost is the platform's alone (USG-7). */
const accountSettled = (op: OperationMoney): bigint =>
  op.outcome === 'failed' ? 0n : op.settledMicrousd;

/** Moves the totals by the difference between an operation's two states. */
export async function moveTotals(
  tx: Tx,
  before: OperationMoney | undefined,
  after: OperationMoney,
): Promise<void> {
  const held = heldOf(after) - (before ? heldOf(before) : 0n);
  const platform = after.settledMicrousd - (before?.settledMicrousd ?? 0n);
  const account =
    accountSettled(after) - (before ? accountSettled(before) : 0n);
  const rows = [
    { accountId: null, day: null, settled: platform, held },
    { accountId: null, day: after.openedDay, settled: platform, held: 0n },
    { accountId: after.accountId, day: null, settled: account, held },
    {
      accountId: after.accountId,
      day: after.openedDay,
      settled: account,
      held: 0n,
    },
  ].filter((row) => row.settled !== 0n || row.held !== 0n);
  if (rows.length === 0) {
    return;
  }
  // CHECKs apply to a proposed insert row before ON CONFLICT, so a negative delta cannot
  // ride an upsert: create the missing rows at zero, then add the deltas.
  await tx
    .insert(usageTotal)
    .values(
      rows.map((row) => ({
        mode: after.mode,
        accountId: row.accountId,
        day: row.day,
        settledMicrousd: 0n,
        heldMicrousd: 0n,
      })),
    )
    .onConflictDoNothing();
  const deltas = sql.join(
    rows.map(
      (row) =>
        sql`(${row.accountId}::uuid, ${row.day}::date, ${row.settled}::bigint, ${row.held}::bigint)`,
    ),
    sql`, `,
  );
  await tx.execute(sql`
    update usage_total t
    set settled_microusd = t.settled_microusd + v.settled,
        held_microusd = t.held_microusd + v.held
    from (values ${deltas}) as v(account_id, day, settled, held)
    where t.mode = ${after.mode}
      and t.account_id is not distinct from v.account_id
      and t.day is not distinct from v.day`);
}

export interface LimitUsage {
  readonly accountId: string | null;
  readonly window: 'lifetime' | 'day';
  readonly limitMicrousd: bigint;
  readonly version: number;
  /** What the limit counts: settled in its window plus everything held in its scope. */
  readonly countedMicrousd: bigint;
  readonly settledMicrousd: bigint;
  readonly heldMicrousd: bigint;
  readonly remainingMicrousd: bigint;
}

/** The platform's and, when given, one account's limits in `mode`, with what each counts today. */
export async function limitUsage(
  db: Executor,
  mode: Mode,
  accountId: string | null,
): Promise<LimitUsage[]> {
  const scope =
    accountId === null
      ? isNull(usageLimit.accountId)
      : or(isNull(usageLimit.accountId), eq(usageLimit.accountId, accountId));
  const limits = await db
    .select()
    .from(usageLimit)
    .where(and(eq(usageLimit.mode, mode), scope));
  const { rows: totals } = await db.execute<{
    account_id: string | null;
    day: string | null;
    settled: string;
    held: string;
  }>(sql`
    select account_id, day, settled_microusd::text as settled, held_microusd::text as held
    from usage_total
    where mode = ${mode}
      and (account_id is null or account_id = ${accountId})
      and (day is null or day = ${today})`);
  const total = (scopeId: string | null, lifetime: boolean) =>
    totals.find(
      (row) => row.account_id === scopeId && (row.day === null) === lifetime,
    );
  return limits.map((limit) => {
    const window = limit.window as LimitUsage['window'];
    const lifetime = total(limit.accountId, true);
    const settled = BigInt(
      total(limit.accountId, window === 'lifetime')?.settled ?? '0',
    );
    const held = BigInt(lifetime?.held ?? '0');
    const counted = settled + held;
    return {
      accountId: limit.accountId,
      window,
      limitMicrousd: limit.amountMicrousd,
      version: limit.version,
      countedMicrousd: counted,
      settledMicrousd: settled,
      heldMicrousd: held,
      remainingMicrousd: limit.amountMicrousd - counted,
    };
  });
}

/**
 * The refusal an operation with this cap would get now, or undefined when every
 * applicable limit has room (USG-10, USG-12).
 */
export async function headroomRefusal(
  tx: Executor,
  mode: Mode,
  accountId: string,
  amount: bigint,
): Promise<DenyReason | undefined> {
  const usage = await limitUsage(tx, mode, accountId);
  const has = (account: boolean, window: LimitUsage['window']) =>
    usage.some(
      (limit) =>
        (limit.accountId !== null) === account && limit.window === window,
    );
  if (!has(false, 'lifetime') || !has(false, 'day') || !has(true, 'lifetime')) {
    return 'limit_missing';
  }
  const over = (account: boolean) =>
    usage.some(
      (limit) =>
        (limit.accountId !== null) === account &&
        limit.remainingMicrousd < amount,
    );
  if (over(true)) {
    return 'account_limit_exceeded';
  }
  return over(false) ? 'platform_limit_exceeded' : undefined;
}
