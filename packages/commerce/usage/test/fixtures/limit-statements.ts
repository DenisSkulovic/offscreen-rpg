import { storedRow, storedRows } from '@offscreen/db/testing';
import type { ExpectedStatement, Statement } from '@offscreen/db/testing';
import { usageLimit, usageLimitChange } from '../../src/db/tables/index.js';
import { LIMIT_ACCOUNT } from './limit-row.js';

/** What the limit service asks, each statement once, with the rows a case answers it with. */

type Row = Readonly<Record<string, unknown>>;

export const AT = '2026-12-22T10:00:00.000000Z';
export const CHANGE = '00000000-0000-4000-8000-000000000002';
export const LIMIT = '00000000-0000-4000-8000-000000000004';
const METER = '00000000-0000-4000-8000-000000000003';

/** The time of a change, then the write of the limit and of its record. */
export const CHANGE_WRITES: readonly ExpectedStatement[] = [
  {
    statement: 'clock_timestamp()',
    answer: [{ at: AT }],
    times: 1,
  },
  { statement: /^(insert into|update) "usage_limit" /, times: 1 },
  { statement: 'insert into "usage_limit_change"', times: 1 },
];

/** The account's meter of scope everything: 300 settled for ever, 50 held now. */
export const METER_READ: ExpectedStatement = {
  statement: 'FROM usage_meter WHERE',
  values: ['live', LIMIT_ACCOUNT, '\u001F\u001F'],
  answer: [
    {
      id: METER,
      account_id: LIMIT_ACCOUNT,
      scope_key: '\u001F\u001F',
      settled: '300',
      held: '50',
    },
  ],
  times: 1,
};

/** The calendar around the asked moment. */
export const CALENDAR_READ: ExpectedStatement = {
  statement: 'date_trunc',
  values: [AT],
  answer: [
    {
      day: '2026-12-22',
      week_start: '2026-12-21',
      month_start: '2026-12-01',
      day_start: 'day-start',
      day_end: 'day-end',
      week_begin: 'week-start',
      week_end: 'week-end',
      month_begin: 'month-start',
      month_end: 'month-end',
    },
  ],
  times: 1,
};

/** 10, 20 and 30 settled this day, week and month. */
export const DAYS_READ: ExpectedStatement = {
  statement: 'FROM usage_meter_day',
  values: [METER, '2026-12-21', '2026-12-01'],
  answer: [
    {
      meter_id: METER,
      day_total: '10',
      week_total: '20',
      month_total: '30',
    },
  ],
  times: 1,
};

/** The newest window of `LIMIT`, current at the asked moment, with 70 settled in it. */
export const WINDOW_READ: ExpectedStatement = {
  statement: 'FROM usage_limit_window',
  values: [LIMIT, AT],
  answer: [
    {
      limit_id: LIMIT,
      starts_at: 'window-start',
      ends_at: 'window-end',
      settled: '70',
      current: true,
    },
  ],
  times: 1,
};

/** A stored limit; what a case does not say is an account's live lifetime limit of 1,000. */
export function makeStoredLimit(changes: Row = {}): Row {
  return storedRow(usageLimit, {
    id: LIMIT,
    mode: 'live',
    account_id: LIMIT_ACCOUNT,
    window: 'lifetime',
    amount_microusd: 1000n,
    version: 1,
    ...changes,
  });
}

/** The look for the change identity, and the first change of `makeStoredLimit()` when it was used. */
export function makeChangeRead(found: 'none' | 'used'): ExpectedStatement {
  const used = {
    ...makeStoredLimit(),
    ...storedRow(usageLimitChange, {
      change_id: CHANGE,
      limit_id: LIMIT,
      version: 1,
      kind: 'set',
      amount_microusd: 5n,
      operator_id: 'operator',
      reason: 'why',
    }),
  };
  return {
    statement: 'from "usage_limit_change" inner join "usage_limit"',
    values: [CHANGE],
    answer: storedRows(found === 'used' ? [used] : []),
    times: 1,
  };
}

/** What a change reads before it is refused or made, given the limit it names. */
export function makeChangeFacts(
  current: Row | undefined,
  { payerExists = true, activeLimits = 1 } = {},
): readonly ExpectedStatement[] {
  return [
    makeChangeRead('none'),
    makePayerRead(payerExists),
    makeNamedRead(current === undefined ? [] : [makeStoredLimit(current)]),
    makeActiveCount(activeLimits),
  ];
}

/** The first table that each statement reads. */
export function listReadTables(
  statements: readonly Statement[],
): readonly (string | undefined)[] {
  return statements.map(({ text }) => /\bfrom\s+"?(\w+)/i.exec(text)?.[1]);
}

/** The record of a change of `LIMIT` as it is written; what a case does not say is the caller's. */
export function makeRecord(changes: Row): Row {
  return {
    change_id: CHANGE,
    limit_id: LIMIT,
    operator_id: 'operator',
    reason: 'why',
    changed_at: AT,
    ...changes,
  };
}

/** The active limits of the platform and the account. */
export function makeLimitsRead(rows: readonly Row[]): ExpectedStatement {
  return {
    statement: /from "usage_limit" where .*"retired_at" is null/,
    values: ['live', LIMIT_ACCOUNT],
    answer: storedRows(rows),
    times: 1,
  };
}

function makePayerRead(exists: boolean): ExpectedStatement {
  return {
    statement: 'from "usage_account" where "usage_account"."id" = $1',
    values: [LIMIT_ACCOUNT],
    answer: exists ? [{ id: LIMIT_ACCOUNT }] : [],
    times: 1,
  };
}

/** The look for the limit the change names. */
function makeNamedRead(rows: readonly Row[]): ExpectedStatement {
  return {
    statement: /^select "id".* from "usage_limit" where .*"window" = \$/,
    values: ['live', LIMIT_ACCOUNT, 'lifetime'],
    answer: storedRows(rows),
    times: 1,
  };
}

function makeActiveCount(count: number): ExpectedStatement {
  return {
    statement: 'select count(*) from "usage_limit"',
    values: ['live', LIMIT_ACCOUNT],
    answer: [{ count }],
    times: 1,
  };
}
