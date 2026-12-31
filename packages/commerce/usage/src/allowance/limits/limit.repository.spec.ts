import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { makeLimitChange } from '../../../test/fixtures/limit-facts.js';
import { LIMIT_ACCOUNT } from '../../../test/fixtures/limit-row.js';
import { LimitRepository } from './limit.repository.js';

function setup(statement: string) {
  const { db, queries } = scriptedDatabase([{ statement, times: 1 }]);
  return {
    limitRepository: new LimitRepository(),
    db,
    /** What the one statement filters by, and with which values. */
    readFilter: () =>
      queries().map(({ text, values }) => ({
        where: text.replaceAll('"usage_limit".', '').split(' where ')[1],
        values,
      })),
  };
}

test('USG-291 USG-95 USG-217 the platform’s limits are asked for alone, active and of one mode', async () => {
  const { limitRepository, db, readFilter } = setup('from "usage_limit"');

  await limitRepository.readActiveLimits(db, 'live', null);

  expect(readFilter()).toStrictEqual([
    {
      where: '("mode" = $1 and "retired_at" is null and "account_id" is null)',
      values: ['live'],
    },
  ]);
});

test('USG-36 USG-291 USG-95 an account’s limits are asked for beside the platform’s, active and of one mode', async () => {
  const { limitRepository, db, readFilter } = setup('from "usage_limit"');

  await limitRepository.readActiveLimits(db, 'scripted', LIMIT_ACCOUNT);

  expect(readFilter()).toStrictEqual([
    {
      where:
        '("mode" = $1 and "retired_at" is null and ("account_id" is null or "account_id" = $2))',
      values: ['scripted', LIMIT_ACCOUNT],
    },
  ]);
});

test('USG-85 a limit is found by its mode, payer, scope, window and duration', async () => {
  const { limitRepository, db, readFilter } = setup('from "usage_limit"');

  await db.transaction((tx) =>
    limitRepository.findNamed(tx, makeLimitChange()),
  );

  expect(readFilter()).toStrictEqual([
    {
      where:
        '("mode" = $1 and "account_id" = $2 and "source" = $3 and "provider" = $4 and "item" = $5 and "window" = $6 and "duration_minutes" = $7)',
      values: [
        'scripted',
        LIMIT_ACCOUNT,
        'llm',
        'openrouter',
        'model-a',
        'elapsed',
        300,
      ],
    },
  ]);
});

test('USG-85 a limit of the platform for everything is found by the parts it does not have', async () => {
  const { limitRepository, db, readFilter } = setup('from "usage_limit"');
  const change = makeLimitChange({
    accountId: null,
    scope: { source: null, provider: null, item: null },
    window: 'day',
    durationMinutes: null,
  });

  await db.transaction((tx) => limitRepository.findNamed(tx, change));

  expect(readFilter()).toStrictEqual([
    {
      where:
        '("mode" = $1 and "account_id" is null and "source" is null and "provider" is null and "item" is null and "window" = $2 and "duration_minutes" is null)',
      values: ['scripted', 'day'],
    },
  ]);
});

test.each([
  {
    payer: 'the platform',
    accountId: null,
    where: '("mode" = $1 and "account_id" is null and "retired_at" is null)',
    values: ['scripted'],
  },
  {
    payer: 'an account',
    accountId: LIMIT_ACCOUNT,
    where: '("mode" = $1 and "account_id" = $2 and "retired_at" is null)',
    values: ['scripted', LIMIT_ACCOUNT],
  },
])(
  'USG-67 the active limits of $payer are counted in one mode, without the retired ones',
  async ({ accountId, where, values }) => {
    const { limitRepository, db, readFilter } = setup('count(*)');

    await db.transaction((tx) =>
      limitRepository.readActiveCount(tx, makeLimitChange({ accountId })),
    );

    expect(readFilter()).toStrictEqual([{ where, values }]);
  },
);

test('USG-61 a limit that does not exist is never created by a retirement', async () => {
  const { db } = scriptedDatabase();
  const retirement = makeLimitChange({ kind: 'retire', amountMicrousd: null });

  const inserting = db.transaction((tx) =>
    new LimitRepository().insert(tx, retirement, 'now'),
  );

  await expect(inserting).rejects.toThrow(
    'a retirement names an existing limit',
  );
});
