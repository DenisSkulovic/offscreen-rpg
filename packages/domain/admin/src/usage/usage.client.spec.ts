import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createAdministrationServices } from '@offscreen/usage/administration';
import { COMMAND_ID, ID } from '../../test/fixtures/operator.js';
import {
  accountRow,
  usageLedger,
  type LedgerFacts,
} from '../../test/fixtures/usage-ledger.js';
import { UsageClient } from './usage.client.js';

const setup = (facts: LedgerFacts = {}) => {
  const usage = usageLedger(facts);
  return {
    usage,
    client: new UsageClient(usage.db, createAdministrationServices()),
  };
};

test('AD-65 a change’s transaction is bounded to 5 s before its body runs', async () => {
  const { client, usage } = setup();
  let before: string[] = [];
  const answer = await client.transact(() => {
    before = usage.statements.map((statement) => statement.text);
    return Promise.resolve('done');
  });
  assert.deepEqual(answer, { kind: 'committed', value: 'done' });
  // Lifting the connection's own limit first: a shorter one set over it is ignored (DB-77).
  const [lift, bound] = usage.statements.slice(
    before.length - 2,
    before.length,
  );
  assert.equal(lift?.text, 'set local transaction_timeout = 0');
  assert.ok(bound?.text.includes("set_config('transaction_timeout'"));
  assert.deepEqual(bound?.values, ['5000']);
  assert.deepEqual(usage.control(), ['begin', 'commit']);
});

test('AD-10 AD-11 AD-39 the account reads name the user and the mode', async () => {
  const { client, usage } = setup({ accounts: [accountRow('player')] });
  const read = await client.readAccountUsage('player', 'scripted');
  assert.equal(read.kind, 'account');
  const after = { source: 'a', provider: null, item: null };
  await client.readAccountSpending('player', 'live', after, 7);
  const page = usage.statements.find((s) =>
    s.text.includes('order by "usage_meter"."scope_key"'),
  );
  assert.deepEqual(page?.values, ['live', ID, 'a\u001f\u001f', 7]);
});

test('AD-17 the account list is asked for the rows after the given position, and no more than the limit', async () => {
  const { client, usage } = setup();
  const after = { spentTodayMicrousd: 700n, userId: 'player' };
  await client.listAccounts(after, 7);
  const page = usage.statements.find((s) =>
    /FROM\s+usage_account AS account/.test(s.text),
  );
  assert.deepEqual(page?.values.slice(1), [700n, 700n, 'player', 7]);
});

test('AD-73 the account freeze read names the user', async () => {
  const { client } = setup({
    accounts: [accountRow('player')],
    accountFreeze: 9,
  });
  const read = await client.readAccountFreeze('player');
  assert.ok(read.kind === 'account');
  assert.equal(read.freeze?.version, 9);
});

test('AD-43 the platform freeze read is the platform’s latest', async () => {
  const { client } = setup({ platformFreeze: 3, accountFreeze: 9 });
  assert.equal((await client.readPlatformFreeze())?.version, 3);
});

test('AD-12 AD-16 AD-44 the account, the limit and the freeze are written inside the given transaction', async () => {
  const { client, usage } = setup({ accounts: [accountRow('player')] });
  const answer = await client.transact(async (tx, fin) => [
    await client.createAccount(tx, fin, 'player'),
    await client.setLimit(tx, fin, {
      changeId: COMMAND_ID,
      mode: 'live',
      accountId: ID,
      window: 'lifetime',
      amountMicrousd: 5n,
      expectedVersion: null,
      operatorId: 'staff',
      reason: 'why',
    }),
    await client.setFreeze(tx, fin, {
      changeId: COMMAND_ID,
      accountId: null,
      frozen: true,
      expectedVersion: null,
      operatorId: 'staff',
      reason: 'why',
    }),
  ]);
  assert.deepEqual(answer, {
    kind: 'committed',
    value: [
      { kind: 'account', accountId: ID },
      { kind: 'set', version: 1 },
      { kind: 'set', version: 1 },
    ],
  });
  for (const table of [
    'usage_account',
    'usage_limit',
    'usage_limit_change',
    'usage_freeze_change',
  ]) {
    assert.equal(usage.inserts(table).length, 1, table);
  }
});
