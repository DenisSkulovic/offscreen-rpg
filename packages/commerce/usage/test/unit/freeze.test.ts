import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  storedRow as row,
  storedRows,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  usageAccount,
  usageFreezeChange,
  usageLimit,
  usageMeter,
} from '../../src/db/tables/index.js';
import { AccountRepository } from '../../src/accounts/account.repository.js';
import { AccountService } from '../../src/accounts/account.service.js';
import {
  listUsageAccounts,
  readAccountUsage,
  createAccount,
  readPlatformFreeze,
  setFreeze,
} from '../fixtures/administration.js';
import { financeTransaction, lockPayer } from '../fixtures/funded.js';

const accounts = new AccountService(new AccountRepository());

const ACCOUNT = '00000000-0000-4000-8000-000000000001';
const CHANGE = '00000000-0000-4000-8000-000000000002';
const AT = '2026-12-22T10:00:00.000Z';

const recorded = (values: Record<string, unknown> = {}) =>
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

type Rows = readonly Record<string, unknown>[];

interface Stored {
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
function server({ accounts = [], replay = [], latest = [] }: Stored = {}) {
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
      { latest: [recorded({ version: 3, account_id: null })] },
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
    [[recorded({ account_id: null })], true],
    [[recorded(lifted), recorded({ account_id: null })], true],
    [[recorded(), recorded({ ...lifted, account_id: null })], true],
    [[recorded(lifted), recorded({ ...lifted, account_id: null })], false],
  ];
  for (const [latest, expected] of cases) {
    const { db } = server({
      accounts: [row(usageAccount, { id: ACCOUNT })],
      latest,
    });
    const refusal = await financeTransaction(db, (tx) =>
      accounts.readSpendingRefusal(tx, ACCOUNT),
    );
    assert.ok(refusal.status === 'committed');
    assert.equal(refusal.value, expected ? 'frozen' : undefined);
  }
  assert.equal(await readPlatformFreeze(server().db), null);
  assert.deepEqual(
    await readPlatformFreeze(
      server({ latest: [recorded({ account_id: null })] }).db,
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
        accounts: [row(usageAccount, { id: ACCOUNT, user_id: 'user-1' })],
        latest,
      }).db,
      { userId: 'user-1', mode: 'live' },
    );
    assert.ok(usage.status === 'account');
    return usage.freeze;
  };
  const platform = recorded({ account_id: null, version: 7 });
  assert.equal(await read([platform]), null);
  assert.deepEqual(await read([platform, recorded()]), {
    frozen: true,
    version: 1,
    operatorId: 'operator',
    reason: 'why',
    changedAt: AT,
  });
});

test('USG-36 the account read returns what of the asked mode’s settled money is provisional', async () => {
  const provisional = async (mode: 'live' | 'scripted'): Promise<unknown> => {
    const { db } = server({
      accounts: [row(usageAccount, { id: ACCOUNT, user_id: 'user-1' })],
    });
    const usage = await readAccountUsage(db, { userId: 'user-1', mode });
    assert.ok(usage.status === 'account');
    return usage.provisionalMicrousd;
  };
  assert.equal(await provisional('live'), 40n);
  assert.equal(await provisional('scripted'), 0n);
});

test('USG-71 a page lists each account with its freeze, allowance, settled money and what of it is provisional', async () => {
  const stored = {
    accounts: [
      row(usageAccount, { id: ACCOUNT, user_id: 'user-1', created_at: AT }),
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
        scripted: {
          allowanceMicrousd: null,
          spentMicrousd: 0n,
          provisionalMicrousd: 0n,
        },
        live: {
          allowanceMicrousd: 5_000_000n,
          spentMicrousd: 250n,
          provisionalMicrousd: 40n,
        },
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
  const held = [row(usageAccount, { id: ACCOUNT, user_id: 'user-1' })];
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
