// A scripted PostgreSQL holding what Usage's statements read and write for Admin.
// Rows are keyed in their table's column order, because Drizzle reads them by position.
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { COMMAND_ID, ID } from './operator.js';

export const AT = '2026-12-08T09:00:00.000Z';

/** A recorded freeze change. */
export const freezeRow = (
  version: number,
  accountId: string | null = null,
  changeId = ID,
) => ({
  changeId,
  accountId,
  version,
  frozen: true,
  operatorId: 'staff',
  reason: 'why',
  changedAt: AT,
});

export const accountRow = (userId: string, id = ID) => ({
  id,
  userId,
  createdAt: AT,
});

export const limitRow = (
  accountId: string | null,
  amount: string,
  mode = 'live',
) => ({
  id: COMMAND_ID,
  mode,
  accountId,
  source: null,
  provider: null,
  item: null,
  window: 'lifetime',
  durationMinutes: null,
  amountMicrousd: amount,
  version: 1,
  retiredAt: null,
  updatedAt: AT,
});

export const meterRow = (source: string, settled: string, held = '0') => ({
  id: COMMAND_ID,
  mode: 'live',
  accountId: ID,
  source,
  provider: null,
  item: null,
  scopeKey: source,
  settledMicrousd: settled,
  heldMicrousd: held,
});

export interface LedgerFacts {
  /** The database clock's answer to each grant check in turn; the last one repeats. */
  grantCurrent?: readonly boolean[];
  accounts?: readonly ReturnType<typeof accountRow>[];
  /** What each user of the list spent today; the others spent nothing. */
  spentToday?: Readonly<Record<string, string>>;
  platformFreeze?: number | undefined;
  accountFreeze?: number | undefined;
  /** The freeze change already recorded under the command's ID. */
  recordedFreeze?: ReturnType<typeof freezeRow>;
  limits?: readonly ReturnType<typeof limitRow>[];
  /** The account's spending by scope, one page's worth of rows. */
  meters?: readonly ReturnType<typeof meterRow>[];
  provisional?: readonly {
    accountId: string;
    mode: string;
    microusd: string;
  }[];
  /** Statements that fail, before anything else answers them. */
  failing?: readonly { statement: RegExp; error: Error }[];
}

export function usageLedger(facts: LedgerFacts = {}, events: string[] = []) {
  const {
    grantCurrent = [true],
    accounts = [],
    spentToday = {},
    platformFreeze,
    accountFreeze,
    recordedFreeze,
    limits = [],
    meters = [],
    provisional = [],
    failing = [],
  } = facts;
  let checks = 0;
  const found = (value: unknown) =>
    accounts.filter((row) => row.userId === value || row.id === value);
  const statements: ExpectedStatement[] = [
    ...failing.map(({ statement, error }) => ({ statement, answer: error })),
    { statement: 'lock_timeout', answer: [{ previous: '0' }] },
    { statement: 'pg_advisory_xact_lock' },
    { statement: 'set local transaction_timeout' },
    { statement: "set_config('transaction_timeout'" },
    {
      statement: 'clock_timestamp() <',
      answer: () => {
        events.push('grant-check');
        checks += 1;
        return [{ current: grantCurrent[checks - 1] ?? grantCurrent.at(-1) }];
      },
    },
    { statement: ') AS at', answer: [{ at: AT }] },
    {
      statement: '"usage_freeze_change"."change_id" = $1',
      answer: recordedFreeze ? [recordedFreeze] : [],
    },
    {
      statement: 'where "usage_freeze_change"."account_id" is null order by',
      answer:
        platformFreeze === undefined ? [] : [freezeRow(platformFreeze, null)],
    },
    {
      statement: 'where "usage_freeze_change"."account_id" = $1 order by',
      answer: accountFreeze === undefined ? [] : [freezeRow(accountFreeze, ID)],
    },
    {
      // The account list reads the freezes of its whole page at once.
      statement: 'select distinct on ("usage_freeze_change"."account_id")',
      answer: ({ values }) =>
        accountFreeze === undefined
          ? []
          : values.map((accountId) => ({
              accountId,
              frozen: freezeRow(accountFreeze, ID).frozen,
            })),
    },
    { statement: 'insert into "usage_freeze_change"' },
    {
      statement: 'select "id" from "usage_account" where',
      answer: ({ values }) => found(values[0]).map(({ id }) => ({ id })),
    },
    {
      statement: 'where "usage_account"."user_id" = $1',
      answer: ({ values }) => found(values[0]),
    },
    {
      // The account list, in the order of what each spent today.
      statement: 'FROM usage_account AS account',
      answer: () =>
        accounts.map(({ id, userId, createdAt }) => ({
          id,
          user_id: userId,
          created_at: createdAt,
          spent_today: spentToday[userId] ?? '0',
        })),
    },
    { statement: 'insert into "usage_account"' },
    { statement: 'from "usage_limit_change" inner join' },
    { statement: 'select count(*) from "usage_limit"', answer: [{ n: 0 }] },
    {
      statement: /from "usage_limit" where .*"usage_limit"\."window" = /,
    },
    {
      statement: 'from "usage_limit" where',
      answer: ({ values }) => limits.filter((row) => values.includes(row.mode)),
    },
    { statement: 'insert into "usage_limit_change"' },
    { statement: 'insert into "usage_limit"' },
    { statement: 'order by "usage_meter"."scope_key"', answer: meters },
    { statement: 'FROM usage_meter WHERE' },
    { statement: 'from "usage_meter" where' },
    {
      statement: 'from "usage_attempt" inner join "usage_operation"',
      answer: provisional,
    },
  ];
  const usage = scriptedDatabase(
    statements.map((statement) => ({ ...statement, optional: true })),
  );
  /** The inserts into one table. */
  const inserts = (table: string) =>
    usage.statements.filter((s) =>
      s.text.startsWith(`insert into "${table}" `),
    );
  /** Transaction control only, in order. */
  const control = () =>
    usage.statements
      .map((s) => s.text.split(' ')[0]?.toLowerCase() ?? '')
      .filter((word) => ['begin', 'commit', 'rollback'].includes(word));
  return { ...usage, inserts, control };
}
