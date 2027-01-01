import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { makeDriverError } from '../../test/fixtures/driver-error.js';
import { FinanceLockRepository } from './finance-lock.repository.js';
import { LockWaitOver } from './lock-wait.errors.js';
import type { NamedPayer } from './payer.types.js';

const FIRST = '00000000-0000-4000-8000-000000000001';
const SECOND = '00000000-0000-4000-8000-000000000002';

function setup(script: readonly ExpectedStatement[] = []) {
  const { db, queries } = scriptedDatabase(script);
  return { db, queries, financeLocks: new FinanceLockRepository() };
}

/** The wait is limited to 1 s, and the caller had set 7 s. */
const LIMITED: ExpectedStatement = {
  statement: "current_setting('lock_timeout')",
  values: ['1s'],
  answer: [{ previous: '7s' }],
  times: 1,
};
const RESTORED: ExpectedStatement = {
  statement: "set_config('lock_timeout'",
  values: ['7s'],
  times: 1,
};

test('USG-44 USG-313 Usage’s one lock is waited for at most 1 s, and then the caller’s own wait is set again', async () => {
  const { db, queries, financeLocks } = setup([
    LIMITED,
    { statement: 'pg_advisory_xact_lock', times: 1 },
    RESTORED,
  ]);

  await db.transaction((tx) =>
    financeLocks.waitBriefly(tx, () => financeLocks.takeLock(tx)),
  );

  expect(queries().map(({ values }) => values)).toStrictEqual([
    ['1s'],
    [714_092_631],
    ['7s'],
  ]);
});

test.each([
  { method: 'takeFreezeLock', lock: '(', key: 714_092_632 },
  { method: 'shareFreezeLock', lock: '_shared(', key: 714_092_632 },
  { method: 'takePlatformLimitsLock', lock: '(', key: 714_092_633 },
] as const)(
  'USG-308 USG-309 USG-313 $method takes the lock $key, waited for at most 1 s',
  async ({ method, lock, key }) => {
    const { db, queries, financeLocks } = setup([
      LIMITED,
      { statement: `pg_advisory_xact_lock${lock}$1)`, times: 1 },
      RESTORED,
    ]);

    await db.transaction((tx) => financeLocks[method](tx));

    expect(queries()[1]?.values).toStrictEqual([key]);
  },
);

test.each(['waitBriefly', 'waitBrieflyAtEnd'] as const)(
  'USG-313 a lock that %s is not granted in time is told apart from the caller’s own, and any other error goes on unchanged',
  async (method) => {
    const timeout = makeDriverError('55P03');
    const other = makeDriverError('40P01');
    const { db, financeLocks } = setup([{ ...LIMITED, times: 2 }]);
    const takeWith = (error: Error) =>
      db.transaction((tx) =>
        financeLocks[method](tx, () => Promise.reject(error)),
      );

    await expect(takeWith(timeout)).rejects.toStrictEqual(
      new LockWaitOver(timeout),
    );
    await expect(takeWith(other)).rejects.toBe(other);
  },
);

test('USG-313 a transaction that cannot read its lock setting is a defect, not a refusal', async () => {
  const { db, financeLocks } = setup([
    { statement: "current_setting('lock_timeout')", answer: [] },
  ]);

  const locking = db.transaction((tx) => financeLocks.takeFreezeLock(tx));

  await expect(locking).rejects.toThrow(
    'the lock timeout setting was not read',
  );
});

test.each<{
  readonly named: string;
  readonly payer: NamedPayer;
  readonly from: RegExp;
  readonly values: readonly unknown[];
}>([
  {
    named: 'a user',
    payer: { userId: 'user-1' },
    from: /FROM usage_account AS account WHERE account.user_id = \$1/,
    values: ['user-1'],
  },
  {
    named: 'an operation',
    payer: { operationId: FIRST },
    from: /FROM usage_operation AS operation WHERE operation.id = ANY/,
    values: [`{${FIRST}}`],
  },
  {
    named: 'an attempt',
    payer: { attemptId: FIRST },
    from: /INNER JOIN usage_operation AS operation .* WHERE attempt.id = \$1/,
    values: [FIRST],
  },
  {
    named: 'the operations that a read lists',
    payer: { listOperations: () => Promise.resolve([FIRST, SECOND]) },
    from: /FROM usage_operation AS operation WHERE operation.id = ANY/,
    values: [`{${FIRST},${SECOND}}`],
  },
])(
  'USG-301 USG-302 the payer named by $named is locked, in the order of the account ids',
  async ({ payer, from, values }) => {
    const { db, queries, financeLocks } = setup([
      {
        statement: /ORDER BY account.id FOR NO KEY UPDATE$/,
        answer: [{ id: FIRST }, { id: SECOND }],
        times: 1,
      },
    ]);

    const held = await db.transaction((tx) =>
      financeLocks.lockPayers(tx, payer),
    );

    expect(held).toStrictEqual([FIRST, SECOND]);
    expect(queries()[0]?.text.replace(/\s+/g, ' ')).toMatch(from);
    expect(queries()[0]?.values).toStrictEqual(values);
  },
);

test.each<{ readonly named: string; readonly payer: NamedPayer }>([
  { named: 'nobody', payer: 'nobody' },
  { named: 'a user that is no id', payer: { userId: '' } },
  { named: 'an operation that is no id', payer: { operationId: 'op' } },
  { named: 'an attempt that is no id', payer: { attemptId: 'attempt' } },
  {
    named: 'a read that lists no operation',
    payer: { listOperations: () => Promise.resolve([]) },
  },
])('USG-319 naming $named locks nobody and asks nothing', async ({ payer }) => {
  const { db, queries, financeLocks } = setup();

  const held = await db.transaction((tx) => financeLocks.lockPayers(tx, payer));

  expect(held).toStrictEqual([]);
  expect(queries()).toStrictEqual([]);
});
