import assert from 'node:assert/strict';
import { test } from 'node:test';

import { scriptedClient } from '../../test/fixtures/scripted-client.js';
import { TargetDatabaseRepository } from './target-database.repository.js';

// What the repository decides from an answer; the queries themselves are proven on PostgreSQL.
const repository = new TargetDatabaseRepository();

test('DB-23 the identity is the answered row, or none', async (t) => {
  const row = {
    session_user: 'a',
    current_user: 'b',
    db: 'c',
    recovery: false,
  };
  const found = await scriptedClient(t, [
    { statement: 'session_user', answer: [row] },
  ]);
  assert.deepEqual(await repository.findIdentity(found.client), row);
  const none = await scriptedClient(t, [{ statement: 'session_user' }]);
  assert.equal(await repository.findIdentity(none.client), undefined);
});

test('DB-24 DB-27 DB-28 any answered row means privileged, foreign or occupied', async (t) => {
  for (const [statement, ask] of [
    ['pg_has_role', 'isPrivilegedRole'],
    ['nspowner', 'hasForeignObjects'],
    ['LIMIT 1', 'isOccupied'],
  ] as const) {
    for (const [rows, expected] of [
      [[], false],
      [[{ found: 1 }], true],
    ] as const) {
      const { client } = await scriptedClient(t, [{ statement, answer: rows }]);
      assert.equal(await repository[ask](client), expected, ask);
    }
  }
});

test('DB-25 the lock is held only when the server says it was acquired', async (t) => {
  for (const [rows, expected] of [
    [[{ acquired: true }], true],
    [[{ acquired: false }], false],
    [[{ acquired: 't' }], false],
    [[], false],
  ] as const) {
    const { client } = await scriptedClient(t, [
      {
        statement: 'pg_try_advisory_lock',
        values: ['683291351'],
        answer: rows,
      },
    ]);
    assert.equal(await repository.tryLock(client), expected);
  }
});

test('DB-41 the run waits at most two seconds for a table lock', async (t) => {
  const { client } = await scriptedClient(t, [
    { statement: "set_config('lock_timeout'", values: ['2s'] },
  ]);
  await repository.setLockTimeout(client);
});

test('DB-18 DB-26 the ledger is its recorded rows, and empty without asking where there is none', async (t) => {
  const missing = await scriptedClient(t, [
    { statement: 'to_regclass', answer: [{ ledger: null }] },
  ]);
  assert.deepEqual(await repository.readLedger(missing.client), []);
  assert.equal(missing.statements.length, 1);
  const rows = [{ hash: 'h', created_at: '1' }];
  const present = await scriptedClient(t, [
    { statement: 'to_regclass', answer: [{ ledger: 'ledger' }] },
    { statement: 'ORDER BY id', answer: rows },
  ]);
  assert.deepEqual(await repository.readLedger(present.client), rows);
});
