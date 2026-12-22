import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { usageLimit } from './db/tables/index.js';
import type { Mode } from './inputs.js';
import { scopeKeyOf } from './meters.js';
import { calendarOf, calendarSums, iso, type Calendar } from './calendar.js';

/*
 * What each limit counts at one admission time (USG-5, USG-6, USG-63): its meter's money in
 * its window, plus everything its scope still holds. Admission and the account read share
 * this, so a read never disagrees with the refusal an opening would get.
 */

export type LimitRow = typeof usageLimit.$inferSelect;

/** The admission time: read once, after the finance lock is held. */
export async function clockTime(db: Executor): Promise<string> {
  const { rows } = await db.execute<{ at: string }>(
    sql`select ${iso(sql`clock_timestamp()`)} as at`,
  );
  const [row] = rows;
  if (row === undefined) {
    throw new Error('the clock was not read');
  }
  return row.at;
}

/** A current elapsed window of a limit. */
export interface CurrentWindow {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly settledMicrousd: bigint;
}

export interface CountedLimit {
  readonly limit: LimitRow;
  readonly settledMicrousd: bigint;
  readonly heldMicrousd: bigint;
  readonly countedMicrousd: bigint;
  readonly remainingMicrousd: bigint;
  /** The current period: none for lifetime and for an elapsed limit with no current window. */
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
  /** The newest window of an elapsed limit, whether or not it is still current. */
  readonly newestWindow: (CurrentWindow & { readonly current: boolean }) | null;
}

export interface MeterMoney {
  readonly id: string;
  readonly settled: bigint;
  readonly held: bigint;
}

const meterOf = (accountId: string | null, key: string) =>
  `${accountId ?? ''}|${key}`;

/** The meters of the limits' scopes, by payer and scope key. */
async function metersOf(
  db: Executor,
  mode: Mode,
  accountId: string | null,
  limits: readonly LimitRow[],
): Promise<Map<string, MeterMoney>> {
  const keys = [...new Set(limits.map(scopeKeyOf))];
  const { rows } = await db.execute<{
    id: string;
    account_id: string | null;
    scope_key: string;
    settled: string;
    held: string;
  }>(sql`
    select id::text, account_id::text, scope_key, settled_microusd::text as settled, held_microusd::text as held
    from usage_meter
    where mode = ${mode} and (account_id is null or account_id = ${accountId})
      and scope_key in (${sql.join(
        keys.map((key) => sql`${key}`),
        sql`, `,
      )})`);
  return new Map(
    rows.map((row) => [
      meterOf(row.account_id, row.scope_key),
      { id: row.id, settled: BigInt(row.settled), held: BigInt(row.held) },
    ]),
  );
}

/** The newest window of each elapsed limit, and whether it is current at `at`. */
async function newestWindows(
  db: Executor,
  at: string,
  limitIds: readonly string[],
): Promise<Map<string, NonNullable<CountedLimit['newestWindow']>>> {
  if (limitIds.length === 0) {
    return new Map();
  }
  const { rows } = await db.execute<{
    limit_id: string;
    starts_at: string;
    ends_at: string;
    settled: string;
    current: boolean;
  }>(sql`
    select l.id::text as limit_id, ${iso(sql`w.starts_at`)} as starts_at,
      ${iso(sql`w.ends_at`)} as ends_at, w.settled_microusd::text as settled,
      w.ends_at > ${at}::timestamptz as current
    from (values ${sql.join(
      limitIds.map((id) => sql`(${id}::uuid)`),
      sql`, `,
    )}) as l(id)
    -- One primary-key lookup per limit (USG-49): its newest window, however many it has had.
    cross join lateral (
      select starts_at, ends_at, settled_microusd from usage_limit_window
      where limit_id = l.id order by starts_at desc limit 1
    ) w`);
  return new Map(
    rows.map((row) => [
      row.limit_id,
      {
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        settledMicrousd: BigInt(row.settled),
        current: row.current,
      },
    ]),
  );
}

/** The active limits of the platform and one account in `mode`: at most 64 rows. */
export async function activeLimits(
  db: Executor,
  mode: Mode,
  /** The account whose limits apply beside the platform's; none for the platform's alone. */
  accountId: string | null,
): Promise<LimitRow[]> {
  return db
    .select()
    .from(usageLimit)
    .where(
      and(
        eq(usageLimit.mode, mode),
        isNull(usageLimit.retiredAt),
        accountId === null
          ? isNull(usageLimit.accountId)
          : or(
              isNull(usageLimit.accountId),
              eq(usageLimit.accountId, accountId),
            ),
      ),
    );
}

/** Everything the counts of one admission time are read from. */
export interface Basis {
  readonly meters: Map<string, MeterMoney>;
  readonly calendar: Calendar | undefined;
  readonly sums: Map<string, Record<'day' | 'week' | 'month', bigint>>;
  readonly windows: Map<string, NonNullable<CountedLimit['newestWindow']>>;
}

interface InWindow {
  readonly settled: bigint;
  readonly period: { readonly start: string; readonly end: string } | null;
}

/** Elapsed: only the newest window counts, and only while it is current. */
function elapsedIn(newest: CountedLimit['newestWindow']): InWindow {
  if (newest?.current !== true) {
    return { settled: 0n, period: null };
  }
  return {
    settled: newest.settledMicrousd,
    period: { start: newest.startsAt, end: newest.endsAt },
  };
}

/** Day, week and month: the meter's day buckets inside the current calendar period. */
function calendarIn(
  window: 'day' | 'week' | 'month',
  meter: MeterMoney | undefined,
  basis: Basis,
): InWindow {
  const { calendar } = basis;
  if (calendar === undefined) {
    throw new Error('the calendar was not read');
  }
  return {
    settled: (meter && basis.sums.get(meter.id)?.[window]) ?? 0n,
    period: calendar.periods[window],
  };
}

function inWindow(
  limit: LimitRow,
  meter: MeterMoney | undefined,
  basis: Basis,
): InWindow {
  if (limit.window === 'lifetime') {
    return { settled: meter?.settled ?? 0n, period: null };
  }
  if (limit.window === 'elapsed') {
    return elapsedIn(basis.windows.get(limit.id) ?? null);
  }
  return calendarIn(limit.window, meter, basis);
}

/** What one limit counts, decided from what was read; the reads are `countLimits`’s. */
export function countOne(limit: LimitRow, basis: Basis): CountedLimit {
  const meter = basis.meters.get(meterOf(limit.accountId, scopeKeyOf(limit)));
  const held = meter?.held ?? 0n;
  const { settled, period } = inWindow(limit, meter, basis);
  return {
    limit,
    settledMicrousd: settled,
    heldMicrousd: held,
    countedMicrousd: settled + held,
    remainingMicrousd: limit.amountMicrousd - settled - held,
    periodStart: period?.start ?? null,
    periodEnd: period?.end ?? null,
    newestWindow: basis.windows.get(limit.id) ?? null,
  };
}

/** The payer, mode and instant a count is made for. */
export interface CountAt {
  readonly mode: Mode;
  /** None when only the platform's limits are counted. */
  readonly accountId: string | null;
  readonly at: string;
}

/**
 * What each of `limits` counts at `at`: settled money in its current window plus the held
 * money of its scope, whatever window the holds were admitted in.
 */
export async function countLimits(
  db: Executor,
  { mode, accountId, at }: CountAt,
  limits: readonly LimitRow[],
): Promise<CountedLimit[]> {
  if (limits.length === 0) {
    return [];
  }
  const meters = await metersOf(db, mode, accountId, limits);
  const meterIds = limits.flatMap(
    (l) => meters.get(meterOf(l.accountId, scopeKeyOf(l)))?.id ?? [],
  );
  const calendar = limits.some((l) =>
    ['day', 'week', 'month'].includes(l.window),
  )
    ? await calendarOf(db, at)
    : undefined;
  const sums = calendar
    ? await calendarSums(db, calendar, meterIds)
    : new Map<string, Record<'day' | 'week' | 'month', bigint>>();
  const windows = await newestWindows(
    db,
    at,
    limits.filter((l) => l.window === 'elapsed').map((l) => l.id),
  );
  const basis: Basis = { meters, calendar, sums, windows };
  return limits.map((limit) => countOne(limit, basis));
}
