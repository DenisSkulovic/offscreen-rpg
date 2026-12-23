import assert from 'node:assert/strict';
import { test } from 'node:test';
import { storedRow as row } from '@offscreen/db/testing';
import {
  ACCOUNT,
  CHANGE,
  recorded,
  server,
  type Rows,
  type Stored,
} from '../../../test/fixtures/freeze-ledger.js';
import { financeTransaction } from '../../../test/fixtures/funded.js';
import { usageAccount } from '../../db/tables/index.js';
import { AccountRepository } from './account.repository.js';
import { AccountService } from './account.service.js';

const service = new AccountService(new AccountRepository());
const setFreeze = service.setFreeze.bind(service);
const lockPayer = service.lockPayer.bind(service);
const createAccount = service.createAccount.bind(service);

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
      service.readSpendingRefusal(tx, ACCOUNT),
    );
    assert.ok(refusal.status === 'committed');
    assert.equal(refusal.value, expected ? 'frozen' : undefined);
  }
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
