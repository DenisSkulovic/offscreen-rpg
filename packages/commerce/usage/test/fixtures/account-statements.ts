import { storedRow, storedRows } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { usageAccount } from '../../src/db/tables/index.js';
import { ACCOUNT, CHANGE } from './freeze-ledger.js';
import type { Rows } from './freeze-ledger.js';

/** What the account service asks, each statement once, with the rows a case answers it with. */

const LATEST_FIRST = 'order by "usage_freeze_change"."version" desc limit $';

export const HELD = [
  storedRow(usageAccount, { id: ACCOUNT, user_id: 'user-1' }),
];

export const FREEZE_INSERT: ExpectedStatement = {
  statement: 'insert into "usage_freeze_change"',
  times: 1,
};

/** The plain read of the user's account, whose row the transaction already holds. */
export function makePayerRead(accounts: Rows): ExpectedStatement {
  return {
    statement: /from "usage_account" where .*"user_id" = \$1$/,
    values: ['user-1'],
    answer: storedRows(accounts),
    times: 1,
  };
}

export function makeCreation(found: Rows): readonly ExpectedStatement[] {
  return [
    {
      statement:
        /^insert into "usage_account" .* on conflict \("user_id"\) do nothing$/,
      values: ['user-1'],
      times: 1,
    },
    {
      statement: /from "usage_account" where .*"user_id" = \$1$/,
      values: ['user-1'],
      answer: storedRows(found),
      times: 1,
    },
  ];
}

export function makeAccountRead(accounts: Rows): ExpectedStatement {
  return {
    statement: 'from "usage_account" where "usage_account"."id" = $1',
    values: [ACCOUNT],
    answer: storedRows(accounts),
    times: 1,
  };
}

/** The look for a record of the change identity. */
export function makeRecordRead(records: Rows): ExpectedStatement {
  return {
    statement:
      'from "usage_freeze_change" where "usage_freeze_change"."change_id" = $1',
    values: [CHANGE],
    answer: storedRows(records),
    times: 1,
  };
}

export function makePlatformFreezeRead(latest: Rows): ExpectedStatement {
  return {
    statement: `"account_id" is null ${LATEST_FIRST}`,
    values: [1],
    answer: storedRows(latest),
    times: 1,
  };
}

export function makeAccountFreezeRead(latest: Rows): ExpectedStatement {
  return {
    statement: `"account_id" = $1 ${LATEST_FIRST}`,
    values: [ACCOUNT, 1],
    answer: storedRows(latest),
    times: 1,
  };
}
