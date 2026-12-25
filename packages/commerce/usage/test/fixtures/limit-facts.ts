import type {
  CountedLimit,
  CountFacts,
  LimitChange,
  NewestWindow,
  RecordedLimitChange,
  RequestedAllocation,
} from '../../src/allowance/limits/limit.rules.js';
import { limitRow, LIMIT_ACCOUNT } from './limit-row.js';

const METER = '00000000-0000-4000-8000-000000000003';

export const SCOPE = {
  source: 'llm',
  provider: 'openrouter',
  item: 'model-a',
};

/** The route of another text model. */
export const LARGE = { ...SCOPE, item: 'model-b' };

/** 400 for each of two text models and 300 for images. */
export const DEMAND: readonly RequestedAllocation[] = [
  { ...SCOPE, maxMicrousd: 400n },
  { ...LARGE, maxMicrousd: 400n },
  {
    source: 'image',
    provider: 'openrouter',
    item: 'image-a',
    maxMicrousd: 300n,
  },
];

/** 300 settled for ever, 50 held now; 10, 20 and 30 settled this day, week and month. */
export function makeCountFacts(changes: Partial<CountFacts> = {}): CountFacts {
  return {
    meters: new Map([
      [
        `${LIMIT_ACCOUNT}|\u001F\u001F`,
        { id: METER, settled: 300n, held: 50n },
      ],
    ]),
    calendar: {
      day: '2026-12-22',
      weekStart: '2026-12-21',
      monthStart: '2026-12-01',
      periods: {
        day: { start: 'day-start', end: 'day-end' },
        week: { start: 'week-start', end: 'week-end' },
        month: { start: 'month-start', end: 'month-end' },
      },
    },
    sums: new Map([[METER, { day: 10n, week: 20n, month: 30n }]]),
    windows: new Map(),
    ...changes,
  };
}

/** The newest window of an elapsed limit, with 70 settled in it. */
export function makeWindow(changes: Partial<NewestWindow> = {}): NewestWindow {
  return {
    startsAt: 'window-start',
    endsAt: 'window-end',
    settledMicrousd: 70n,
    current: true,
    ...changes,
  };
}

/** A set of an account's elapsed limit of one route, against its version 1. */
export function makeLimitChange(
  changes: Partial<LimitChange> = {},
): LimitChange {
  return {
    kind: 'set',
    changeId: 'change',
    mode: 'scripted',
    accountId: LIMIT_ACCOUNT,
    scope: SCOPE,
    window: 'elapsed',
    durationMinutes: 300,
    amountMicrousd: 5000n,
    expectedVersion: 1,
    operatorId: 'operator',
    reason: 'why',
    ...changes,
  };
}

/** The record of `makeLimitChange()`, which gave version 2. */
export function makeRecordedChange(
  changes: Partial<RecordedLimitChange['change']> = {},
): RecordedLimitChange {
  return {
    limit: {
      mode: 'scripted',
      accountId: LIMIT_ACCOUNT,
      ...SCOPE,
      window: 'elapsed',
      durationMinutes: 300,
    },
    change: {
      kind: 'set',
      amountMicrousd: 5000n,
      version: 2,
      operatorId: 'operator',
      reason: 'why',
      ...changes,
    },
  };
}

/** A limit with `remainingMicrousd` of room. */
export function makeCounted(
  limit: Parameters<typeof limitRow>[0],
  remainingMicrousd: bigint,
): CountedLimit {
  return {
    limit: limitRow(limit),
    settledMicrousd: 0n,
    heldMicrousd: 0n,
    countedMicrousd: 0n,
    remainingMicrousd,
    periodStart: null,
    periodEnd: null,
    newestWindow: undefined,
  };
}

export function makeAllocation(
  changes: Partial<RequestedAllocation> = {},
): RequestedAllocation {
  return { ...SCOPE, maxMicrousd: 1n, ...changes };
}
