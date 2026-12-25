import { expect, test } from 'vitest';

import { scriptedClient } from '../../test/fixtures/scripted-client.js';
import type { ExpectedStatement } from '../testing/index.js';
import { TargetDatabaseRepository } from './target-database.repository.js';

// What the repository decides from an answer; the queries themselves are proven on PostgreSQL.
const IDENTITY = {
  session_user: 'a',
  current_user: 'b',
  db: 'c',
  recovery: false,
};
const FOUND = [{ found: 1 }];

async function setup(expected: readonly ExpectedStatement[]) {
  return {
    TargetDatabaseRepository: new TargetDatabaseRepository(),
    ...(await scriptedClient(expected)),
  };
}

test.each([
  { rows: [IDENTITY], identity: IDENTITY },
  { rows: [], identity: undefined },
])(
  'DB-23 the identity is the answered row, or none: $identity',
  async ({ rows, identity }) => {
    const { TargetDatabaseRepository: repository, client } = await setup([
      { statement: 'session_user', answer: rows },
    ]);

    const found = await repository.findIdentity(client);

    expect(found).toStrictEqual(identity);
  },
);

test.each([
  {
    statement: 'pg_has_role',
    ask: 'isPrivilegedRole',
    rows: [],
    is: false,
  },
  {
    statement: 'pg_has_role',
    ask: 'isPrivilegedRole',
    rows: FOUND,
    is: true,
  },
  { statement: 'nspowner', ask: 'hasForeignObjects', rows: [], is: false },
  { statement: 'nspowner', ask: 'hasForeignObjects', rows: FOUND, is: true },
  { statement: 'LIMIT 1', ask: 'isOccupied', rows: [], is: false },
  { statement: 'LIMIT 1', ask: 'isOccupied', rows: FOUND, is: true },
] as const)(
  'DB-24 DB-27 DB-28 $ask is $is by whether any row is answered',
  async ({ statement, ask, rows, is }) => {
    const { TargetDatabaseRepository: repository, client } = await setup([
      { statement, answer: rows },
    ]);

    const answer = await repository[ask](client);

    expect(answer).toBe(is);
  },
);

test.each([
  { rows: [{ acquired: true }], held: true },
  { rows: [{ acquired: false }], held: false },
  { rows: [{ acquired: 't' }], held: false },
  { rows: [], held: false },
])(
  'DB-25 the lock is held only when the server says it was acquired: $rows',
  async ({ rows, held }) => {
    const { TargetDatabaseRepository: repository, client } = await setup([
      {
        statement: 'pg_try_advisory_lock',
        values: ['683291351'],
        answer: rows,
      },
    ]);

    const locked = await repository.tryLock(client);

    expect(locked).toBe(held);
  },
);

test('DB-41 the run waits at most two seconds for a table lock', async () => {
  const {
    TargetDatabaseRepository: repository,
    client,
    statements,
  } = await setup([{ statement: "set_config('lock_timeout'", values: ['2s'] }]);

  await repository.setLockTimeout(client);

  expect(statements).toHaveLength(1);
});

test('DB-18 DB-26 a missing ledger is empty without being read', async () => {
  const {
    TargetDatabaseRepository: repository,
    client,
    statements,
  } = await setup([{ statement: 'to_regclass', answer: [{ ledger: null }] }]);

  const ledger = await repository.readLedger(client);

  expect(ledger).toStrictEqual([]);
  expect(statements).toHaveLength(1);
});

test('DB-18 DB-26 the ledger is its recorded rows', async () => {
  const rows = [{ hash: 'h', created_at: '1' }];
  const { TargetDatabaseRepository: repository, client } = await setup([
    { statement: 'to_regclass', answer: [{ ledger: 'ledger' }] },
    { statement: 'ORDER BY id', answer: rows },
  ]);

  const ledger = await repository.readLedger(client);

  expect(ledger).toStrictEqual(rows);
});
