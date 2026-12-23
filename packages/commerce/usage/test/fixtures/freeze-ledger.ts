// A ledger over a scripted driver for what reads a freeze: its changes, accounts and totals.
import {
  scriptedDatabase,
  storedRow as row,
  storedRows,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  usageFreezeChange,
  usageLimit,
  usageMeter,
} from '../../src/db/tables/index.js';

export const ACCOUNT = '00000000-0000-4000-8000-000000000001';

export const CHANGE = '00000000-0000-4000-8000-000000000002';

export const AT = '2026-12-22T10:00:00.000Z';

export const recorded = (values: Record<string, unknown> = {}) =>
  row(usageFreezeChange, {
    change_id: CHANGE,
    account_id: ACCOUNT,
    version: 1,
    frozen: true,
    operator_id: 'operator',
    reason: 'why',
    changed_at: AT,
    ...values,
  });

export type Rows = readonly Record<string, unknown>[];

export interface Stored {
  accounts?: Rows;
  /** What a lookup by change identity finds. */
  replay?: Rows;
  /** The latest changes, of the account and of the platform. */
  latest?: Rows;
}

const orderBy = 'order by "usage_freeze_change"."version" desc';

const FREEZE = 'from "usage_freeze_change" where "usage_freeze_change".';

/**
 * The ledger's rows, each found only by its own identity. What a call reaches differs by case, so
 * every statement is optional; each case asserts what the answers lead to.
 */
export function server({
  accounts = [],
  replay = [],
  latest = [],
}: Stored = {}) {
  const latestOf = (accountId: string | null) =>
    storedRows(latest.filter((change) => change.account_id === accountId));
  const held = storedRows(accounts);
  const expected: ExpectedStatement[] = [
    { statement: 'lock_timeout', answer: [{ previous: '0' }] },
    { statement: 'pg_advisory_xact_lock' },
    { statement: 'clock_timestamp()', answer: [{ at: AT }] },
    {
      statement: `${FREEZE}"change_id" = $1`,
      values: [CHANGE],
      answer: storedRows(replay),
    },
    {
      statement: `${FREEZE}"account_id" is null ${orderBy}`,
      answer: latestOf(null),
    },
    {
      statement: `${FREEZE}"account_id" = $1 ${orderBy}`,
      values: [ACCOUNT],
      answer: latestOf(ACCOUNT),
    },
    { statement: 'insert into "usage_freeze_change"', values: [CHANGE] },
    {
      statement: 'from "usage_account" where "usage_account"."id" = $1',
      values: [ACCOUNT],
      answer: held,
    },
    {
      statement: 'from "usage_account" where "usage_account"."user_id" = $1',
      values: ['user-1'],
      answer: held,
    },
    { statement: 'insert into "usage_account"', values: ['user-1'] },
    // A page: from the start, then strictly after a user.
    { statement: /from "usage_account" order by .* limit/, answer: held },
    {
      statement: /from "usage_account" where .*"user_id" > \$1 order by/,
      values: ['user-1', 10],
    },
    // An empty page asks for the totals of no account.
    { statement: /from "usage_(limit|meter)" where \(false and/ },
    {
      statement: 'from "usage_limit" where',
      values: [ACCOUNT],
      answer: storedRows([
        row(usageLimit, {
          account_id: ACCOUNT,
          mode: 'live',
          window: 'lifetime',
          amount_microusd: '5000000',
        }),
      ]),
    },
    {
      statement: 'from "usage_meter" where',
      values: [ACCOUNT],
      answer: storedRows([
        row(usageMeter, {
          account_id: ACCOUNT,
          mode: 'live',
          settled_microusd: '250',
        }),
      ]),
    },
    { statement: 'from usage_meter where', values: [ACCOUNT] },
    {
      statement: 'from "usage_attempt" inner join "usage_operation"',
      values: [ACCOUNT],
      answer: [{ accountId: ACCOUNT, mode: 'live', microusd: '40' }],
    },
    {
      statement: /from "usage_attempt" inner join .* where \(false and/,
    },
  ];
  return scriptedDatabase(
    expected.map((statement) => ({ ...statement, optional: true })),
  );
}
