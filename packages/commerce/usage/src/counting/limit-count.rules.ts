import type { Calendar } from './calendar.types.js';
import type { usageLimit } from '../db/tables/index.js';
import type { Mode } from '../values/usage-value.schema.js';
import { scopeKeyOf } from '../meters/meter.rules.js';

/*
 * What each limit counts at one admission time (USG-5, USG-6, USG-63): its meter's money in
 * its window, plus everything its scope still holds. Admission and the account read share
 * this, so a read never disagrees with the refusal an opening would get.
 */

export type LimitRow = typeof usageLimit.$inferSelect;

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

export const meterOf = (accountId: string | null, key: string) =>
  `${accountId ?? ''}|${key}`;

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
