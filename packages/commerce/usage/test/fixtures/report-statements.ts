import { storedRow, storedRows } from '@offscreen/db/testing';
import type { ExpectedStatement, Statement } from '@offscreen/db/testing';
import { AccountRepository } from '../../src/allowance/accounts/account.repository.js';
import { LimitRepository } from '../../src/allowance/limits/limit.repository.js';
import { LimitService } from '../../src/allowance/limits/limit.service.js';
import { MeterRepository } from '../../src/allowance/meters/meter.repository.js';
import { DatabaseClockRepository } from '../../src/db/database-clock.repository.js';
import {
  usageAccount,
  usageAllocation,
  usageAttempt,
  usageFreezeChange,
  usageLimit,
  usageMeter,
} from '../../src/db/tables/index.js';
import { AccountListRepository } from '../../src/reports/account-list.repository.js';
import { UsageReportRepository } from '../../src/reports/usage-report.repository.js';
import type { UsageReportService } from '../../src/reports/usage-report.service.js';
import { FinanceLockRepository } from '../../src/transaction/finance-lock.repository.js';
import { ACCOUNT, AT, makeRead, OPERATION, ROUTE } from './scripted-ledger.js';

/** What the reports read, each statement once, with the rows a case answers it with. */

type Row = Readonly<Record<string, unknown>>;

export const CHANGED_AT = '2026-12-22T10:00:00.000Z';

/** How a transaction starts whose reads all see one state and that can write nothing. */
export const SNAPSHOT = 'begin isolation level repeatable read read only';

/** The service over its real repositories and services: only the database is a case's own. */
export function makeUsageReportParts(): ConstructorParameters<
  typeof UsageReportService
> {
  const accounts = new AccountRepository();
  const clock = new DatabaseClockRepository();
  return [
    new UsageReportRepository(),
    new AccountListRepository(),
    accounts,
    new LimitService(
      new LimitRepository(),
      new MeterRepository(),
      accounts,
      clock,
      new FinanceLockRepository(),
    ),
    clock,
  ];
}

export function makeStoredAccount(changes: Row = {}): Row {
  return storedRow(usageAccount, {
    id: ACCOUNT,
    user_id: 'user-1',
    created_at: CHANGED_AT,
    ...changes,
  });
}

/** The freeze change `makeFreezeRead` answers when it is frozen. */
export const FROZEN = {
  frozen: true,
  version: 7,
  operatorId: 'operator',
  reason: 'why',
  changedAt: CHANGED_AT,
};

/** The account of `user-1`. */
export function makeUserRead(found: 'found' | 'none'): ExpectedStatement {
  return makeRead(
    /from "usage_account" where "usage_account"."user_id" = \$1$/,
    ['user-1'],
    found === 'found' ? [makeStoredAccount()] : [],
  );
}

/**
 * A page of accounts in the order of what each spent on the day of the clock's moment, strictly
 * after the position `after`.
 */
export function makePageRead(
  after: {
    readonly spentTodayMicrousd: bigint;
    readonly userId: string;
  } | null,
  size: number,
  accounts: readonly Row[],
): ExpectedStatement {
  return {
    statement:
      /FROM usage_account AS account .* ORDER BY listed\.spent_today DESC, user_id/,
    values:
      after === null
        ? [AT, size]
        : [
            AT,
            after.spentTodayMicrousd,
            after.spentTodayMicrousd,
            after.userId,
            size,
          ],
    answer: accounts.map((account) => ({ spent_today: '0', ...account })),
    times: 1,
  };
}

/** A listed account as the page's one statement answers it. */
export function makeListedRow(changes: Row = {}): Row {
  return {
    id: ACCOUNT,
    user_id: 'user-1',
    created_at: CHANGED_AT,
    spent_today: '0',
    ...changes,
  };
}

/** The latest freeze change of `accountId`, or of the platform for null. */
export function makeFreezeRead(
  accountId: string | null,
  latest?: { readonly frozen: boolean },
): ExpectedStatement {
  const latestRow = 'order by "usage_freeze_change"."version" desc limit $';
  const row = storedRow(usageFreezeChange, {
    account_id: accountId,
    version: 7,
    operator_id: 'operator',
    reason: 'why',
    changed_at: CHANGED_AT,
    ...latest,
  });
  return makeRead(
    accountId === null
      ? `"account_id" is null ${latestRow}`
      : `"account_id" = $1 ${latestRow}`,
    accountId === null ? [1] : [accountId, 1],
    latest === undefined ? [] : [row],
  );
}

/** The latest freeze change of each listed account that has one, read at once. */
export function makeLatestFreezesRead(
  frozenByAccount: Readonly<Record<string, boolean>>,
): ExpectedStatement {
  return {
    statement:
      /^select distinct on \("usage_freeze_change"."account_id"\) .* where "usage_freeze_change"."account_id" in \(.*\) order by "usage_freeze_change"."account_id" desc, "usage_freeze_change"."version" desc$/,
    values: Object.keys(frozenByAccount),
    answer: Object.entries(frozenByAccount).map(([accountId, frozen]) => ({
      accountId,
      frozen,
    })),
    times: 1,
  };
}

/** The estimates of these accounts whose record is still to be read, summed by account and mode. */
export function makeProvisionalRead(
  accountIds: readonly string[],
  sums: readonly Row[],
): ExpectedStatement {
  return {
    statement:
      /sum\(.*"cost_microusd"\)::text from "usage_attempt" inner join "usage_operation" .*"reconcile_after" is not null\) group by .*"account_id", .*"mode"$/,
    values: accountIds,
    answer: sums,
    times: 1,
  };
}

/** One limit of the platform over everything, 300 of 1,000 settled and 50 held under it. */
export function makePlatformReads(): readonly ExpectedStatement[] {
  return [
    makeRead(
      /from "usage_limit" where \(.*"retired_at" is null and "usage_limit"."account_id" is null\)$/,
      ['scripted'],
      [
        storedRow(usageLimit, {
          id: 'limit-1',
          mode: 'scripted',
          window: 'lifetime',
          amount_microusd: '1000',
          version: 3,
        }),
      ],
    ),
    {
      statement: 'FROM usage_meter WHERE',
      values: ['scripted', null, '\u001F\u001F'],
      answer: [
        {
          ids: ['meter-1'],
          account_id: null,
          scope_key: '\u001F\u001F',
          settled: '300',
        },
      ],
      times: 1,
    },
  ];
}

/** The allowance and the settled money over everything of the listed accounts. */
export function makeTotalReads(
  accountIds: readonly string[],
): readonly ExpectedStatement[] {
  return [
    makeRead(
      /from "usage_limit" where \(.*"account_id" in \(.*\) and .*"window" = \$\d+ and .*"source" is null and .*"provider" is null and .*"item" is null and .*"retired_at" is null\)$/,
      [...accountIds, 'lifetime'],
      [
        storedRow(usageLimit, {
          account_id: ACCOUNT,
          mode: 'live',
          window: 'lifetime',
          amount_microusd: '5000000',
        }),
      ],
    ),
    makeRead(
      /from "usage_meter" where \(.*"account_id" in \(.*\) and .*"source" is null and .*"provider" is null and .*"item" is null\)$/,
      accountIds,
      [
        storedRow(usageMeter, {
          account_id: ACCOUNT,
          mode: 'live',
          settled_microusd: '250',
        }),
      ],
    ),
  ];
}

/** One scope of the account's page, with 3 settled. */
export function makeStoredScope(): Row {
  return storedRow(usageMeter, {
    account_id: ACCOUNT,
    mode: 'live',
    source: 'llm',
    settled_microusd: '3',
  });
}

/** The totals and the freezes of no account. */
export const EMPTY_TOTALS: readonly ExpectedStatement[] = [
  { statement: /from "usage_limit" where \(false and/, times: 1 },
  { statement: /from "usage_meter" where \(false and/, times: 1 },
  {
    statement: /from "usage_attempt" inner join .* where \(false and/,
    times: 1,
  },
  { statement: /from "usage_freeze_change" where false/, times: 1 },
];

/** The operation found by its id. */
export function makeOperationRead(rows: readonly Row[]): ExpectedStatement {
  return makeRead(
    /from "usage_operation" where "usage_operation"."id" = \$1$/,
    [OPERATION],
    rows,
  );
}

/** What belongs to a found operation: its attempts, who reported them, their cost and its budget. */
export function makeOperationParts({
  attempts,
  reporters,
  costUsd,
  allocations,
}: {
  readonly attempts: readonly Row[];
  readonly reporters: readonly Row[];
  readonly costUsd: string | null;
  readonly allocations: readonly Row[];
}): readonly ExpectedStatement[] {
  return [
    {
      statement:
        /from "usage_attempt" where "usage_attempt"."operation_id" = \$1 order by .*"created_at", .*"id"$/,
      values: [OPERATION],
      answer: storedRows(attempts.map(makeStoredAttempt)),
      times: 1,
    },
    {
      statement:
        /from "usage_settlement" inner join "usage_attempt" .*"operation_id" = \$1 and .*"seq" = \$2\)$/,
      values: [OPERATION, 1],
      answer: reporters,
      times: 1,
    },
    {
      statement: 'sum("cost_usd")::text',
      values: [OPERATION],
      answer: [{ total: costUsd }],
      times: 1,
    },
    makeRead(
      /from "usage_allocation" where "usage_allocation"."operation_id" = \$1$/,
      [OPERATION],
      allocations.map((money) =>
        storedRow(usageAllocation, {
          operation_id: OPERATION,
          ...ROUTE,
          ...money,
        }),
      ),
    ),
  ];
}

/** The statements that write, or that hold a row. */
export function listEffects(
  statements: readonly Statement[],
): readonly string[] {
  return statements
    .map(({ text }) => text.trim())
    .filter(
      (text) =>
        !/^(select|with)\s/i.test(text) ||
        /\b(insert into|delete from|update)\s/i.test(text) ||
        /\sfor (update|share|no key|key)\b/i.test(text),
    );
}

function makeStoredAttempt(changes: Row): Row {
  return storedRow(usageAttempt, {
    operation_id: OPERATION,
    ...ROUTE,
    amount_microusd: 100,
    ...changes,
  });
}
