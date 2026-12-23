import assert from 'node:assert/strict';
import { test } from 'node:test';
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

test('AD-30 a change’s transaction is bounded to 5 s before its body runs', async () => {
  const { client, usage } = setup();
  let before: string[] = [];
  const answer = await client.transact(() => {
    before = usage.statements.map((statement) => statement.text);
    return Promise.resolve('done');
  });
  assert.deepEqual(answer, { status: 'committed', value: 'done' });
  assert.equal(before.at(-1), "set local transaction_timeout = '5s'");
  assert.deepEqual(usage.control(), ['begin', 'commit']);
});

test('AD-11 the account reads name the user and the mode', async () => {
  const { client, usage } = setup({ accounts: [accountRow('player')] });
  const read = await client.readAccountUsage('player', 'scripted');
  assert.equal(read.status, 'account');
  const after = { source: 'a', provider: null, item: null };
  await client.readAccountSpending('player', 'live', after, 7);
  const page = usage.statements.find((s) =>
    s.text.includes('order by "usage_meter"."scope_key"'),
  );
  assert.deepEqual(page?.values, ['live', ID, 'a\u001f\u001f', 7]);
});

test('AD-17 the account list is asked for the rows after the given user, and no more than the limit', async () => {
  const { client, usage } = setup();
  await client.listAccounts('player', 7);
  const page = usage.statements.find((s) =>
    s.text.includes('from "usage_account"'),
  );
  assert.deepEqual(page?.values, ['player', 7]);
});

test('AD-16 the platform freeze read is the platform’s latest', async () => {
  const { client } = setup({ platformFreeze: 3, accountFreeze: 9 });
  assert.equal((await client.readPlatformFreeze())?.version, 3);
});

test('AD-12 AD-16 the account, the limit and the freeze are written inside the given transaction', async () => {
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
    status: 'committed',
    value: [
      { status: 'account', accountId: ID },
      { status: 'set', version: 1 },
      { status: 'set', version: 1 },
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
