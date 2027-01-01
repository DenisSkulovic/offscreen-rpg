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

test.each([
  { method: 'takeLock', lock: '(', key: 714_092_631 },
  { method: 'takeFreezeLock', lock: '(', key: 714_092_632 },
  { method: 'shareFreezeLock', lock: '_shared(', key: 714_092_632 },
  { method: 'takePlatformLimitsLock', lock: '(', key: 714_092_633 },
] as const)(
  'USG-44 USG-308 USG-309 USG-313 $method takes the lock $key with its limit of 1 s in one message',
  async ({ method, lock, key }) => {
    const { db, queries, financeLocks } = setup([
      { statement: `pg_advisory_xact_lock${lock}$2)`, times: 1 },
    ]);

    await db.transaction((tx) => financeLocks[method](tx));

    expect(queries().map(({ values }) => values)).toStrictEqual([['1s', key]]);
  },
);

test.each([
  { method: 'takeLock', lock: 'usage' },
  { method: 'takeFreezeLock', lock: 'freeze' },
  { method: 'shareFreezeLock', lock: 'freeze' },
  { method: 'takePlatformLimitsLock', lock: 'platform_limits' },
] as const)(
  'USG-313 $method that is not granted in time names the lock $lock, and any other error goes on as db threw it',
  async ({ method, lock }) => {
    const timeout = makeDriverError('55P03');
    const takeWith = (answer: Error) => {
      const { db, financeLocks } = setup([
        { statement: 'pg_advisory_xact_lock', answer },
      ]);
      return db.transaction((tx) => financeLocks[method](tx));
    };

    await expect(takeWith(timeout)).rejects.toMatchObject({
      name: 'LockWaitOver',
      lock,
    });
    await expect(takeWith(makeDriverError('40P01'))).rejects.toMatchObject({
      cause: { code: '40P01' },
    });
  },
);

test('USG-322 USG-313 the lock of one account’s limit changes is keyed by its id and limited to 1 s in one message', async () => {
  const { db, queries, financeLocks } = setup([
    {
      statement: /pg_advisory_xact_lock\( \$2, hashtext \(\$3::uuid::text\) \)/,
      times: 1,
    },
  ]);

  await db.transaction((tx) => financeLocks.takeAccountLimitsLock(tx, FIRST));

  expect(queries().map(({ values }) => values)).toStrictEqual([
    ['1s', 714_092_634, FIRST],
  ]);
});

test('USG-322 USG-313 a lock of limit changes that is not granted in time names account_limits', async () => {
  const { db, financeLocks } = setup([
    { statement: 'pg_advisory_xact_lock', answer: makeDriverError('55P03') },
  ]);

  const taking = db.transaction((tx) =>
    financeLocks.takeAccountLimitsLock(tx, FIRST),
  );

  await expect(taking).rejects.toMatchObject({
    name: 'LockWaitOver',
    lock: 'account_limits',
  });
});

test('USG-313 the totals are waited for with the limit of 1 s, and a longer wait names them', async () => {
  const timeout = makeDriverError('55P03');
  const { db, queries, financeLocks } = setup([
    { statement: "set_config('lock_timeout'", times: 1 },
  ]);

  const writing = db.transaction((tx) =>
    financeLocks.waitForTotals(tx, () => Promise.reject(timeout)),
  );

  await expect(writing).rejects.toStrictEqual(
    new LockWaitOver('totals', timeout),
  );
  expect(queries().map(({ values }) => values)).toStrictEqual([['1s']]);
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
    from: /WHERE limited.wait IS NOT NULL AND account.user_id = \$2/,
    values: ['1s', 'user-1'],
  },
  {
    named: 'an operation',
    payer: { operationId: FIRST },
    from: /FROM usage_operation AS operation WHERE operation.id = ANY/,
    values: ['1s', `{${FIRST}}`],
  },
  {
    named: 'an attempt',
    payer: { attemptId: FIRST },
    from: /INNER JOIN usage_operation AS operation .* WHERE attempt.id = \$2/,
    values: ['1s', FIRST],
  },
  {
    named: 'the operations that a read lists',
    payer: { listOperations: () => Promise.resolve([FIRST, SECOND]) },
    from: /FROM usage_operation AS operation WHERE operation.id = ANY/,
    values: ['1s', `{${FIRST},${SECOND}}`],
  },
])(
  'USG-301 USG-302 the payer named by $named is locked with the limit of 1 s, in the order of the account ids, in one message',
  async ({ payer, from, values }) => {
    const { db, queries, financeLocks } = setup([
      {
        statement: /ORDER BY account.id FOR NO KEY UPDATE OF account/,
        answer: [{ locked: [FIRST, SECOND] }],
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
