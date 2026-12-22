import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableColumns, type Table } from 'drizzle-orm';
import { scriptedDatabase } from '@offscreen/db/testing';
import { listUsageAccounts } from '../../src/account-list.js';
import { readAccountUsage } from '../../src/account-usage.js';
import { createAccount, lockPayer } from '../../src/accounts.js';
import {
  usageAccount,
  usageFreezeChange,
  usageLimit,
  usageMeter,
} from '../../src/db/tables/index.js';
import { isFrozen, readPlatformFreeze, setFreeze } from '../../src/freeze.js';
import { financeTransaction } from '../../src/transaction.js';

const ACCOUNT = '00000000-0000-4000-8000-000000000001';
const CHANGE = '00000000-0000-4000-8000-000000000002';
const AT = '2026-12-22T10:00:00.000Z';

/** A whole row in the table's column order, as the driver gives it; columns not named are null. */
const row = (table: Table, values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.keys(getTableColumns(table)).map((name) => [
      name,
      values[name] ?? null,
    ]),
  );

const recorded = (values: Record<string, unknown> = {}) =>
  row(usageFreezeChange, {
    changeId: CHANGE,
    accountId: ACCOUNT,
    version: 1,
    frozen: true,
    operatorId: 'operator',
    reason: 'why',
    changedAt: AT,
    ...values,
  });

type Rows = readonly Record<string, unknown>[];

interface Stored {
  accounts?: Rows;
  /** What a lookup by change identity finds. */
  replay?: Rows;
  /** The latest changes, of the account and of the platform. */
  latest?: Rows;
}

function server({ accounts = [], replay = [], latest = [] }: Stored = {}) {
  return scriptedDatabase(({ text }) => {
    if (text.includes("current_setting('lock_timeout')")) {
      return [{ previous: '0' }];
    }
    if (text.includes('clock_timestamp()')) {
      return [{ at: AT }];
    }
    if (!text.startsWith('select')) {
      return [];
    }
    if (text.includes('"usage_freeze_change"."change_id" = $')) {
      return [...replay];
    }
    if (text.includes('from "usage_freeze_change"')) {
      const platform = text.includes('"account_id" is null');
      return latest.filter(
        (change) => (change.accountId === null) === platform,
      );
    }
    if (text.includes('from "usage_account"')) {
      return text.includes('select "id" from')
        ? accounts.map(() => ({ id: ACCOUNT }))
        : [...accounts];
    }
    if (text.includes('from "usage_limit"')) {
      return [
        row(usageLimit, {
          accountId: ACCOUNT,
          mode: 'live',
          window: 'lifetime',
          amountMicrousd: '5000000',
        }),
      ];
    }
    if (text.includes('from "usage_meter"')) {
      return [
        row(usageMeter, {
          accountId: ACCOUNT,
          mode: 'live',
          settledMicrousd: '250',
        }),
      ];
    }
    return [];
  });
}

const input = {
  changeId: CHANGE,
  accountId: ACCOUNT,
  frozen: true,
  expectedVersion: null,
  operatorId: 'operator',
  reason: 'why',
};

async function freeze(stored: Stored, change: object = {}) {
  const { db, statements } = server(stored);
  const result = await financeTransaction(db, (tx, fin) =>
    setFreeze(tx, fin, { ...input, ...change }),
  );
  assert.ok(result.status === 'committed');
  const inserted = statements.filter((s) =>
    s.text.startsWith('insert into "usage_freeze_change"'),
  ).length;
  return { answer: result.value, inserted };
}

test('USG-69 a change gets the next version of the account or the platform', async () => {
  const account = { accounts: [row(usageAccount, { id: ACCOUNT })] };
  assert.deepEqual(await freeze(account), {
    answer: { status: 'set', version: 1 },
    inserted: 1,
  });
  assert.deepEqual(
    await freeze(
      { latest: [recorded({ version: 3, accountId: null })] },
      { accountId: null, frozen: false, expectedVersion: 3 },
    ),
    { answer: { status: 'set', version: 4 }, inserted: 1 },
  );
});

test('USG-69 a repeated change identity answers as before, or conflicts with a different input', async () => {
  const stored = { replay: [recorded()] };
  assert.deepEqual(await freeze(stored), {
    answer: { status: 'existing', version: 1 },
    inserted: 0,
  });
  const other = await freeze(stored, { reason: 'another' });
  assert.equal(other.answer.status, 'conflict');
  assert.equal(other.inserted, 0);
});

test('USG-69 a missing account, a stale version and an invalid input write nothing', async () => {
  const cases: [Stored, object, string][] = [
    [{}, {}, 'account_missing'],
    [
      {
        accounts: [row(usageAccount, { id: ACCOUNT })],
        latest: [recorded()],
      },
      {},
      'version_mismatch',
    ],
    [{}, { reason: '' }, 'invalid_input'],
  ];
  for (const [stored, change, reason] of cases) {
    const { answer, inserted } = await freeze(stored, change);
    assert.deepEqual(answer, { status: 'denied', reason });
    assert.equal(inserted, 0);
  }
});

test('USG-69, USG-70 with no record spending is not frozen; a latest frozen change says it is', async () => {
  const lifted = { version: 2, frozen: false };
  const cases: [Rows, boolean][] = [
    [[], false],
    [[recorded()], true],
    [[recorded({ accountId: null })], true],
    [[recorded(lifted), recorded({ accountId: null })], true],
    [[recorded(), recorded({ ...lifted, accountId: null })], true],
    [[recorded(lifted), recorded({ ...lifted, accountId: null })], false],
  ];
  for (const [latest, expected] of cases) {
    assert.equal(await isFrozen(server({ latest }).db, ACCOUNT), expected);
  }
  assert.equal(await readPlatformFreeze(server().db), null);
  assert.deepEqual(
    await readPlatformFreeze(
      server({ latest: [recorded({ accountId: null })] }).db,
    ),
    {
      frozen: true,
      version: 1,
      operatorId: 'operator',
      reason: 'why',
      changedAt: AT,
    },
  );
});

test('USG-36 the account read returns the account’s own latest freeze change, not the platform’s', async () => {
  const read = async (latest: Rows) => {
    const usage = await readAccountUsage(
      server({
        accounts: [row(usageAccount, { id: ACCOUNT, userId: 'user-1' })],
        latest,
      }).db,
      { userId: 'user-1', mode: 'live' },
    );
    assert.ok(usage.status === 'account');
    return usage.freeze;
  };
  const platform = recorded({ accountId: null, version: 7 });
  assert.equal(await read([platform]), null);
  assert.deepEqual(await read([platform, recorded()]), {
    frozen: true,
    version: 1,
    operatorId: 'operator',
    reason: 'why',
    changedAt: AT,
  });
});

test('USG-71 a page lists each account with its freeze, allowance and settled money', async () => {
  const stored = {
    accounts: [
      row(usageAccount, { id: ACCOUNT, userId: 'user-1', createdAt: AT }),
    ],
    latest: [recorded()],
  };
  const { db, statements } = server(stored);
  assert.deepEqual(await listUsageAccounts(db, { after: null, limit: 500 }), [
    {
      userId: 'user-1',
      createdAt: AT,
      frozen: true,
      modes: {
        scripted: { allowanceMicrousd: null, spentMicrousd: 0n },
        live: { allowanceMicrousd: 5_000_000n, spentMicrousd: 250n },
      },
    },
  ]);
  assert.ok(
    statements.some((s) => s.values.includes(100)),
    'the page size is bounded',
  );
  assert.ok(!statements.some((s) => /^(insert|update|delete)/.test(s.text)));
  const [never] = await listUsageAccounts(
    server({ accounts: stored.accounts }).db,
    { after: null, limit: 1 },
  );
  assert.equal(never?.frozen, false, 'with no record it is not frozen');
  const later = server();
  assert.deepEqual(
    await listUsageAccounts(later.db, { after: 'user-1', limit: 10 }),
    [],
  );
});

test('USG-1, USG-2 the payer is the user’s account, created when there is none', async () => {
  const held = [row(usageAccount, { id: ACCOUNT, userId: 'user-1' })];
  const answers = async (accounts: Rows, userId: string) => {
    const result = await financeTransaction(
      server({ accounts }).db,
      async (tx, fin) => [
        await lockPayer(tx, fin, userId),
        await createAccount(tx, fin, userId).catch(() => 'not found'),
      ],
    );
    assert.ok(result.status === 'committed');
    return result.value;
  };
  assert.deepEqual(await answers(held, 'user-1'), [
    { status: 'payer', accountId: ACCOUNT },
    { status: 'account', accountId: ACCOUNT },
  ]);
  assert.deepEqual(await answers([], 'user-1'), [
    { status: 'denied', reason: 'payer_missing' },
    'not found',
  ]);
  const refused = { status: 'denied', reason: 'invalid_input' };
  assert.deepEqual(await answers([], ''), [refused, refused]);
});
