import type {
  Calendar,
  CalendarWindow,
  Period,
} from '../../db/calendar.types.js';
import type { usageLimit } from '../../db/tables/index.js';
import type { Mode } from '../../input/input-value.schema.js';
import { conflict } from '../../transaction/refusal.rules.js';
import type { Conflict, RefusalCode } from '../../transaction/refusal.rules.js';
import {
  buildMeterKey,
  buildScopeKey,
  listScopes,
} from '../meters/meter.rules.js';
import type { CalendarSums, MeterMoney, Route } from '../meters/meter.rules.js';
import type { setLimitInput } from './limit.schema.js';

export type Limit = typeof usageLimit.$inferSelect;

/** A parsed change of either kind; a retirement has no amount. */
export type LimitChange = Omit<
  ReturnType<typeof setLimitInput.parse>,
  'amountMicrousd'
> & {
  readonly kind: 'set' | 'retire';
  readonly amountMicrousd: bigint | null;
};

/** A change already recorded, with the limit it changed. */
export interface RecordedLimitChange {
  readonly limit: LimitIdentity;
  readonly change: Pick<
    LimitChange,
    'kind' | 'amountMicrousd' | 'operatorId' | 'reason'
  > & { readonly version: number };
}

/** The payer, mode and instant a count is made for. */
export interface CountAt {
  readonly mode: Mode;
  /** None when only the platform's limits are counted. */
  readonly accountId: string | null;
  readonly at: string;
}

/** The newest window of an elapsed limit, whether or not it is still current. */
export interface NewestWindow {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly settledMicrousd: bigint;
  readonly current: boolean;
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
  /** None for a limit that is not elapsed or never had a window. */
  readonly newestWindow: NewestWindow | undefined;
}

/** Everything the counts of one admission time are read from. */
export interface CountFacts {
  readonly meters: ReadonlyMap<string, MeterMoney>;
  readonly calendar: Calendar | undefined;
  readonly sums: ReadonlyMap<string, CalendarSums>;
  readonly windows: ReadonlyMap<string, NewestWindow>;
}

/** The most an operation asks to spend on one route. */
export type RequestedAllocation = Route & { readonly maxMicrousd: bigint };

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

type CurrentLimit = Pick<Limit, 'version' | 'retiredAt'> | undefined;

interface ChangeFacts {
  /** Whether the account it names exists; true for the platform. */
  readonly payerExists: boolean;
  /** The limit the change names; undefined while it does not exist. */
  readonly current: CurrentLimit;
  /** The payer's active limits in the change's mode. */
  readonly activeLimits: number;
}

/** What a limit's window has settled, and the period it is in. */
interface WindowCount {
  readonly settled: bigint;
  readonly period: Period | undefined;
}

interface AdmissionFacts {
  readonly activeLimits: readonly Limit[];
  /** What the applicable ones of them count now. */
  readonly counted: readonly CountedLimit[];
  readonly allocations: readonly RequestedAllocation[];
}

/** The most active limits per mode, for the platform and for each account (USG-67). */
const MAX_ACTIVE_LIMITS = 32;

/** The earlier answer to this change identity, if it was used (USG-88, USG-89). */
export function replayedLimitChange(
  earlier: RecordedLimitChange | undefined,
  change: LimitChange,
):
  | { readonly kind: 'existing'; readonly version: number }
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
    ? { kind: 'existing', version: earlier.change.version }
    : conflict;
}

/** Why a new change is not made, if it is not (USG-67, USG-87, USG-90, USG-93). */
export function limitChangeRefusal(
  change: LimitChange,
  { payerExists, current, activeLimits }: ChangeFacts,
): RefusalCode | undefined {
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

/**
 * What one limit counts: what its window settled, plus everything its scope still holds (USG-6).
 * Admission and the account read share the window it counts. A read leaves the held part out
 * (USG-295), so until admission goes by what is spent, an opening can be refused while a read
 * still shows something left.
 */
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
    newestWindow: facts.windows.get(limit.id),
  };
}

/** The limits whose scope is one of the five of any of the allocations (USG-9). */
export function applicableLimits(
  limits: readonly Limit[],
  allocations: readonly RequestedAllocation[],
): readonly Limit[] {
  const demand = sumDemandByScope(allocations);
  return limits.filter((limit) => demand.has(buildScopeKey(limit)));
}

/**
 * Why the allocations do not fit the limits, if they do not. The account's limits come before the
 * platform's (USG-10, USG-118, USG-119).
 */
export function admissionRefusal({
  activeLimits,
  counted,
  allocations,
}: AdmissionFacts): RefusalCode | undefined {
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

function buildLimitIdentity(limit: LimitIdentity): string {
  return JSON.stringify([
    limit.mode,
    limit.accountId,
    limit.source,
    limit.provider,
    limit.item,
    limit.window,
    limit.durationMinutes,
  ]);
}

/** The caller named a version other than the limit's current one, or retires a retired limit. */
function isStale(change: LimitChange, current: CurrentLimit): boolean {
  return (
    (current?.version ?? null) !== change.expectedVersion ||
    (change.kind === 'retire' && !isActive(current))
  );
}

/** A limit that does not exist is not active. */
function isActive(current: CurrentLimit): boolean {
  return current?.retiredAt === null;
}

function countWindow(
  limit: Limit,
  meter: MeterMoney | undefined,
  facts: CountFacts,
): WindowCount {
  if (limit.window === 'lifetime') {
    return { settled: meter?.settled ?? 0n, period: undefined };
  }
  if (limit.window === 'elapsed') {
    return countElapsedWindow(facts.windows.get(limit.id));
  }
  return countCalendarWindow(limit.window, meter, facts);
}

/** Only the newest window counts, and only while it is current (USG-108). */
function countElapsedWindow(newest: NewestWindow | undefined): WindowCount {
  if (newest?.current !== true) {
    return { settled: 0n, period: undefined };
  }
  return {
    settled: newest.settledMicrousd,
    period: { start: newest.startsAt, end: newest.endsAt },
  };
}

/** The meter's days inside the current day, week or month (USG-108). */
function countCalendarWindow(
  window: CalendarWindow,
  meter: MeterMoney | undefined,
  { calendar, sums }: CountFacts,
): WindowCount {
  if (calendar === undefined) {
    throw new Error('the calendar was not read');
  }
  return {
    settled: (meter && sums.get(meter.id)?.[window]) ?? 0n,
    period: calendar.periods[window],
  };
}

/** What each scope would hold beyond today if every allocation were admitted, by scope key (USG-116). */
function sumDemandByScope(
  allocations: readonly RequestedAllocation[],
): ReadonlyMap<string, bigint> {
  const demand = new Map<string, bigint>();
  for (const route of allocations) {
    for (const key of listScopes(route).map(buildScopeKey)) {
      demand.set(key, (demand.get(key) ?? 0n) + route.maxMicrousd);
    }
  }
  return demand;
}

/** The account's lifetime limit of scope everything; without it there is nothing to spend (USG-10). */
function isAllowance(limit: Limit): boolean {
  return (
    limit.accountId !== null &&
    limit.window === 'lifetime' &&
    limit.source === null &&
    limit.provider === null &&
    limit.item === null
  );
}
