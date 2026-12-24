import type { usageLimit } from '../../db/tables/index.js';
import {
  conflict,
  type Conflict,
  type DenyReason,
} from '../../transaction/refusal.rules.js';
import type { Mode } from '../../input/input-value.schema.js';
import {
  buildMeterKey,
  buildScopeKey,
  listScopes,
  type MeterMoney,
  type Route,
} from '../meters/meter.rules.js';
import type { Calendar } from '../../db/calendar.types.js';
import type { setLimitInput } from './limit.schema.js';

/*
 * Limits, decided from what was read: whether a change of one is made (USG-4, USG-61, USG-67),
 * what each counts at one admission time (USG-5, USG-6, USG-63) and whether allocations fit all
 * of them (USG-9, USG-10, USG-12). Admission and the account read share the counting, so a read
 * never disagrees with the refusal an opening would get.
 */

export type Limit = typeof usageLimit.$inferSelect;

/** A parsed change of either kind; a retirement has no amount. */
export type LimitChange = Omit<
  ReturnType<typeof setLimitInput.parse>,
  'amountMicrousd'
> & {
  readonly kind: 'set' | 'retire';
  readonly amountMicrousd: bigint | null;
};

type LimitIdentity = Pick<
  Limit,
  | 'mode'
  | 'accountId'
  | 'source'
  | 'provider'
  | 'item'
  | 'window'
  | 'durationMinutes'
>;

/** A change already recorded, with the limit it changed. */
export interface RecordedLimitChange {
  readonly limit: LimitIdentity;
  readonly change: Pick<
    LimitChange,
    'kind' | 'amountMicrousd' | 'operatorId' | 'reason'
  > & { readonly version: number };
}

/** The bound of USG-67 (REQUIREMENTS.md): active limits per mode for the platform and for each account. */
const MAX_ACTIVE_LIMITS = 32;

const buildLimitIdentity = (l: LimitIdentity) =>
  JSON.stringify([
    l.mode,
    l.accountId,
    l.source,
    l.provider,
    l.item,
    l.window,
    l.durationMinutes,
  ]);

/** USG-4 replay: the earlier answer to this change identity, if it was used. */
export function replayedLimitChange(
  earlier: RecordedLimitChange | undefined,
  change: LimitChange,
):
  | { readonly status: 'existing'; readonly version: number }
  | Conflict
  | undefined {
  if (earlier === undefined) {
    return undefined;
  }
  const same =
    buildLimitIdentity(earlier.limit) ===
      buildLimitIdentity({ ...change, ...change.scope }) &&
    earlier.change.kind === change.kind &&
    earlier.change.amountMicrousd === change.amountMicrousd &&
    earlier.change.version === (change.expectedVersion ?? 0) + 1 &&
    earlier.change.operatorId === change.operatorId &&
    earlier.change.reason === change.reason;
  return same
    ? { status: 'existing', version: earlier.change.version }
    : conflict;
}

type CurrentLimit = Pick<Limit, 'version' | 'retiredAt'> | undefined;

const isActive = (current: CurrentLimit): boolean =>
  current?.retiredAt === null;

/** The caller named a version other than the limit's current one, or retires a retired limit. */
const isStale = (change: LimitChange, current: CurrentLimit): boolean =>
  (current?.version ?? null) !== change.expectedVersion ||
  (change.kind === 'retire' && !isActive(current));

/** Why a new change is not made, if it is not. */
export function limitChangeRefusal(
  change: LimitChange,
  facts: {
    /** Whether the account it names exists; true for the platform. */
    readonly payerExists: boolean;
    /** The limit the change names; undefined while it does not exist. */
    readonly current: CurrentLimit;
    /** The payer's active limits in the change's mode. */
    readonly activeLimits: number;
  },
): DenyReason | undefined {
  const { payerExists, current, activeLimits } = facts;
  if (!payerExists) {
    return 'account_missing';
  }
  if (isStale(change, current)) {
    return 'version_mismatch';
  }
  const activates = change.kind === 'set' && !isActive(current);
  return activates && activeLimits >= MAX_ACTIVE_LIMITS
    ? 'limit_bound'
    : undefined;
}

/** The payer, mode and instant a count is made for. */
export interface CountAt {
  readonly mode: Mode;
  /** None when only the platform's limits are counted. */
  readonly accountId: string | null;
  readonly at: string;
}

/** A current elapsed window of a limit. */
export interface CurrentWindow {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly settledMicrousd: bigint;
}

export interface CountedLimit {
  readonly limit: Limit;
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

/** Everything the counts of one admission time are read from. */
export interface CountFacts {
  readonly meters: Map<string, MeterMoney>;
  readonly calendar: Calendar | undefined;
  readonly sums: Map<string, Record<'day' | 'week' | 'month', bigint>>;
  readonly windows: Map<string, NonNullable<CountedLimit['newestWindow']>>;
}

/** What a limit's window has settled, and the period it is in. */
interface WindowCount {
  readonly settled: bigint;
  readonly period: { readonly start: string; readonly end: string } | null;
}

/** Elapsed: only the newest window counts, and only while it is current. */
function countElapsedWindow(newest: CountedLimit['newestWindow']): WindowCount {
  if (newest?.current !== true) {
    return { settled: 0n, period: null };
  }
  return {
    settled: newest.settledMicrousd,
    period: { start: newest.startsAt, end: newest.endsAt },
  };
}

/** Day, week and month: the meter's day buckets inside the current calendar period. */
function countCalendarWindow(
  window: 'day' | 'week' | 'month',
  meter: MeterMoney | undefined,
  facts: CountFacts,
): WindowCount {
  const { calendar } = facts;
  if (calendar === undefined) {
    throw new Error('the calendar was not read');
  }
  return {
    settled: (meter && facts.sums.get(meter.id)?.[window]) ?? 0n,
    period: calendar.periods[window],
  };
}

function countWindow(
  limit: Limit,
  meter: MeterMoney | undefined,
  facts: CountFacts,
): WindowCount {
  if (limit.window === 'lifetime') {
    return { settled: meter?.settled ?? 0n, period: null };
  }
  if (limit.window === 'elapsed') {
    return countElapsedWindow(facts.windows.get(limit.id) ?? null);
  }
  return countCalendarWindow(limit.window, meter, facts);
}

/** What one limit counts: what its window settled, plus everything its scope still holds. */
export function countLimit(limit: Limit, facts: CountFacts): CountedLimit {
  const meter = facts.meters.get(
    buildMeterKey(limit.accountId, buildScopeKey(limit)),
  );
  const held = meter?.held ?? 0n;
  const { settled, period } = countWindow(limit, meter, facts);
  return {
    limit,
    settledMicrousd: settled,
    heldMicrousd: held,
    countedMicrousd: settled + held,
    remainingMicrousd: limit.amountMicrousd - settled - held,
    periodStart: period?.start ?? null,
    periodEnd: period?.end ?? null,
    newestWindow: facts.windows.get(limit.id) ?? null,
  };
}

/** The most an operation asks to spend on one route. */
export type RequestedAllocation = Route & { readonly maxMicrousd: bigint };

/** What each scope would hold beyond today if every allocation were admitted, by scope key. */
function sumDemandByScope(
  allocations: readonly RequestedAllocation[],
): Map<string, bigint> {
  const demand = new Map<string, bigint>();
  for (const route of allocations) {
    for (const key of listScopes(route).map(buildScopeKey)) {
      demand.set(key, (demand.get(key) ?? 0n) + route.maxMicrousd);
    }
  }
  return demand;
}

/** USG-9: the limits whose scope is one of the five of any of the allocations. */
export function applicableLimits(
  limits: readonly Limit[],
  allocations: readonly RequestedAllocation[],
): Limit[] {
  const demand = sumDemandByScope(allocations);
  return limits.filter((limit) => demand.has(buildScopeKey(limit)));
}

/** USG-10: the account's lifetime limit of scope everything; without it there is nothing to spend. */
const isAllowance = (limit: Limit): boolean =>
  limit.accountId !== null &&
  limit.window === 'lifetime' &&
  limit.source === null &&
  limit.provider === null &&
  limit.item === null;

/** USG-10, USG-12: why the allocations do not fit the limits. The account's limits come before the platform's. */
export function admissionRefusal(facts: {
  readonly activeLimits: readonly Limit[];
  /** What the applicable ones of them count now. */
  readonly counted: readonly CountedLimit[];
  readonly allocations: readonly RequestedAllocation[];
}): DenyReason | undefined {
  const { activeLimits, counted, allocations } = facts;
  if (!activeLimits.some(isAllowance)) {
    return 'account_limit_exceeded';
  }
  const demand = sumDemandByScope(allocations);
  const exceeded = counted.filter(
    ({ limit, remainingMicrousd }) =>
      remainingMicrousd < (demand.get(buildScopeKey(limit)) ?? 0n),
  );
  if (exceeded.some(({ limit }) => limit.accountId !== null)) {
    return 'account_limit_exceeded';
  }
  return exceeded.length > 0 ? 'platform_limit_exceeded' : undefined;
}
