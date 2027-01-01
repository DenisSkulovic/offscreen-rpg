import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { makeAllocation } from '../../../test/fixtures/limit-facts.js';
import {
  makeRetirement,
  makeSetting,
} from '../../../test/fixtures/limit-inputs.js';
import { LIMIT_ACCOUNT } from '../../../test/fixtures/limit-row.js';
import {
  AT,
  CALENDAR_READ,
  CHANGE_WRITES,
  DAYS_READ,
  LIMIT,
  listReadTables,
  makeChangeFacts,
  makeChangeRead,
  makeLimitsRead,
  makeRecord,
  makeStoredLimit,
  METER_READ,
  WINDOW_READ,
} from '../../../test/fixtures/limit-statements.js';
import { openLedger } from '../../../test/fixtures/spending-calls.js';
import { afterLock, underLock } from '../../../test/fixtures/under-lock.js';
import { DatabaseClockRepository } from '../../db/database-clock.repository.js';
import { FinanceLockRepository } from '../../transaction/finance-lock.repository.js';
import { AccountRepository } from '../accounts/account.repository.js';
import { MeterRepository } from '../meters/meter.repository.js';
import { LimitRepository } from './limit.repository.js';
import type { RetireLimitInput, SetLimitInput } from './limit.schema.js';
import { LimitService } from './limit.service.js';

const PAYER = { mode: 'live', accountId: LIMIT_ACCOUNT } as const;
const COUNT = { ...PAYER, at: AT };
const RETIRED_AT = '2026-12-01T10:00:00.000000Z';

/** One route of the account, with the most it asks to spend. */
const ASKED = { ...PAYER, routes: [makeAllocation()] };

function setup(script: readonly ExpectedStatement[] = []) {
  const { db, queries, writes } = openLedger(script);
  const limitService = new LimitService(
    new LimitRepository(),
    new MeterRepository(),
    new AccountRepository(),
    new DatabaseClockRepository(),
    new FinanceLockRepository(),
  );
  return {
    limitService,
    db,
    queries,
    writes,
    listReads: () => listReadTables(queries()),
    setLimit: async (input: SetLimitInput) =>
      await underLock(db, (tx, fin) => limitService.setLimit(tx, fin, input)),
    retireLimit: async (input: RetireLimitInput) =>
      await underLock(db, (tx, fin) =>
        limitService.retireLimit(tx, fin, input),
      ),
  };
}

test('USG-309 a change of a platform limit takes the lock of such changes before it looks itself up', async () => {
  const { setLimit, queries } = setup([makeChangeRead('used')]);

  await setLimit(makeSetting({ accountId: null }));

  expect(queries()[0]?.text).toContain('pg_advisory_xact_lock($2)');
  expect(queries()[1]?.text).toContain('from "usage_limit_change"');
});

test('USG-4 USG-86 USG-92 the first setting adds the limit as version 1 and records it with who set it and why', async () => {
  const { setLimit, writes } = setup([
    ...makeChangeFacts(undefined),
    ...CHANGE_WRITES,
  ]);

  const answer = await setLimit(makeSetting());

  const [limit, record, ...others] = writes();
  expect(answer).toStrictEqual({ kind: 'set', version: 1 });
  expect(limit?.row.id).toMatch(/^[\da-f-]{36}$/);
  expect(limit).toStrictEqual({
    write: 'insert usage_limit',
    row: {
      id: limit?.row.id,
      mode: 'live',
      account_id: LIMIT_ACCOUNT,
      source: null,
      provider: null,
      item: null,
      window: 'lifetime',
      duration_minutes: null,
      amount_microusd: 5n,
      version: 1,
      retired_at: 'default',
      updated_at: AT,
    },
  });
  expect(record).toStrictEqual({
    write: 'insert usage_limit_change',
    row: makeRecord({
      limit_id: limit?.row.id,
      version: 1,
      kind: 'set',
      previous_microusd: null,
      amount_microusd: 5n,
    }),
  });
  expect(others).toStrictEqual([]);
});

test.each([
  { limit: 'an active', retiredAt: null },
  { limit: 'a retired', retiredAt: RETIRED_AT },
])(
  'USG-4 USG-86 USG-92 USG-97 setting $limit limit moves that limit alone to its next version, active, and records both amounts',
  async ({ retiredAt }) => {
    const { setLimit, writes } = setup([
      ...makeChangeFacts({ version: 2, retired_at: retiredAt }),
      ...CHANGE_WRITES,
    ]);

    const answer = await setLimit(makeSetting({ expectedVersion: 2 }));

    expect(answer).toStrictEqual({ kind: 'set', version: 3 });
    expect(writes()).toStrictEqual([
      {
        write: 'update usage_limit',
        row: {
          id: LIMIT,
          amount_microusd: 5n,
          version: 3,
          retired_at: null,
          updated_at: AT,
        },
      },
      {
        write: 'insert usage_limit_change',
        row: makeRecord({
          version: 3,
          kind: 'set',
          previous_microusd: 1000n,
          amount_microusd: 5n,
        }),
      },
    ]);
  },
);

test('USG-61 USG-94 USG-39 retiring a limit marks it and records the retirement, and touches nothing else', async () => {
  const { retireLimit, writes } = setup([
    ...makeChangeFacts({ version: 2 }),
    ...CHANGE_WRITES,
  ]);

  const answer = await retireLimit(makeRetirement());

  expect(answer).toStrictEqual({ kind: 'retired', version: 3 });
  expect(writes()).toStrictEqual([
    {
      write: 'update usage_limit',
      row: {
        id: LIMIT,
        amount_microusd: 1000n,
        version: 3,
        retired_at: AT,
        updated_at: AT,
      },
    },
    {
      write: 'insert usage_limit_change',
      row: makeRecord({
        version: 3,
        kind: 'retire',
        previous_microusd: 1000n,
        amount_microusd: null,
      }),
    },
  ]);
});

test.each([
  {
    of: 'the same input',
    amount: 5n,
    expected: { kind: 'existing', version: 1 },
  },
  { of: 'another input', amount: 6n, expected: { kind: 'conflict' } },
])(
  'USG-88 USG-89 USG-322 a recorded change identity with $of is answered from its record, and nothing else but the lock is read or written',
  async ({ amount, expected }) => {
    const { setLimit, listReads } = setup([makeChangeRead('used')]);

    const answer = await setLimit(makeSetting({ amountMicrousd: amount }));

    expect(answer).toStrictEqual(expected);
    // The first is the account's lock, taken before the change looks itself up.
    expect(listReads()).toStrictEqual(['caller', 'usage_limit_change']);
  },
);

test('USG-93 a change identity recorded for a setting is a conflict for a retirement, which writes nothing', async () => {
  const { retireLimit, writes } = setup([makeChangeRead('used')]);

  const answer = await retireLimit(makeRetirement());

  expect(answer).toStrictEqual({ kind: 'conflict' });
  expect(writes()).toStrictEqual([]);
});

test('USG-87 USG-93 a change that names an earlier version is refused and writes nothing', async () => {
  const setting = setup(makeChangeFacts({ version: 2 }));
  const retirement = setup(makeChangeFacts({ version: 2 }));

  const set = await setting.setLimit(makeSetting({ expectedVersion: 1 }));
  const retired = await retirement.retireLimit(
    makeRetirement({ expectedVersion: 1 }),
  );

  const refusal = { kind: 'refused', code: 'version_mismatch' };
  expect([set, retired]).toStrictEqual([refusal, refusal]);
  expect(setting.writes()).toStrictEqual([]);
  expect(retirement.writes()).toStrictEqual([]);
});

test('USG-90 USG-93 a change for an account that does not exist is refused and writes nothing', async () => {
  const facts = makeChangeFacts(undefined, { payerExists: false });
  const setting = setup(facts);
  const retirement = setup(facts);

  const set = await setting.setLimit(makeSetting());
  const retired = await retirement.retireLimit(makeRetirement());

  const refusal = { kind: 'refused', code: 'account_missing' };
  expect([set, retired]).toStrictEqual([refusal, refusal]);
  expect(setting.writes()).toStrictEqual([]);
  expect(retirement.writes()).toStrictEqual([]);
});

test('USG-67 setting a 33rd active limit is refused and writes nothing', async () => {
  const { setLimit, writes } = setup(
    makeChangeFacts(undefined, { activeLimits: 32 }),
  );

  const answer = await setLimit(makeSetting());

  expect(answer).toStrictEqual({ kind: 'refused', code: 'limit_bound' });
  expect(writes()).toStrictEqual([]);
});

test.each([
  { fault: 'an amount below zero', change: { amountMicrousd: -1n } },
  { fault: 'no reason', change: { reason: '' } },
  {
    fault: 'an item without its source',
    change: { scope: { source: null, provider: 'openrouter', item: 'm' } },
  },
  {
    fault: 'an elapsed window of the platform',
    change: { accountId: null, window: 'elapsed', durationMinutes: 60 },
  },
  {
    fault: 'an elapsed window of 59 minutes',
    change: { window: 'elapsed', durationMinutes: 59 },
  },
] as const)(
  'USG-84 USG-91 USG-269 setting a limit with $fault is refused before any statement',
  async ({ change }) => {
    const { setLimit, queries } = setup();

    const answer = await setLimit(makeSetting(change));

    expect(answer).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
    expect(queries()).toStrictEqual([]);
  },
);

test('USG-269 retiring a limit without a reason is refused before any statement', async () => {
  const { retireLimit, queries } = setup();

  const answer = await retireLimit(makeRetirement({ reason: '' }));

  expect(answer).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
  expect(queries()).toStrictEqual([]);
});

test('USG-44 a change of a limit outside its finance transaction is a defect and asks nothing', async () => {
  const { limitService, db, queries } = setup();

  const setting = afterLock(db, (tx, fin) =>
    limitService.setLimit(tx, fin, makeSetting()),
  );
  const retiring = afterLock(db, (tx, fin) =>
    limitService.retireLimit(tx, fin, makeRetirement()),
  );

  await expect(setting).rejects.toThrow('outside its financeTransaction');
  await expect(retiring).rejects.toThrow('outside its financeTransaction');
  expect(queries()).toStrictEqual([]);
});

test('USG-292 without an active limit nothing is counted and nothing more is read', async () => {
  const { limitService, db, listReads } = setup([makeLimitsRead([])]);

  const counted = await limitService.countActiveLimits(db, COUNT);

  expect(counted).toStrictEqual([]);
  expect(listReads()).toStrictEqual(['usage_limit']);
});

test.each([
  {
    limit: 'a lifetime limit from its meter alone',
    rows: [makeStoredLimit()],
    script: [METER_READ],
    counted: [300n],
    reads: ['usage_limit', 'usage_meter'],
  },
  {
    limit: 'a day limit from the days of the calendar around the moment',
    rows: [makeStoredLimit({ window: 'day' })],
    script: [METER_READ, CALENDAR_READ, DAYS_READ],
    counted: [10n],
    reads: ['usage_limit', 'usage_meter', 'local_day', 'usage_meter_day'],
  },
  {
    limit: 'limits of every kind from one read of each',
    rows: [
      makeStoredLimit(),
      makeStoredLimit({ window: 'day' }),
      makeStoredLimit({ window: 'elapsed', duration_minutes: 60 }),
    ],
    script: [METER_READ, CALENDAR_READ, DAYS_READ, WINDOW_READ],
    counted: [300n, 10n, 70n],
    reads: [
      'usage_limit',
      'usage_meter',
      'local_day',
      'usage_meter_day',
      'usage_limit_window',
    ],
  },
])(
  'USG-103 USG-292 at one moment the service counts $limit',
  async ({ rows, script, counted, reads }) => {
    const { limitService, db, listReads } = setup([
      makeLimitsRead(rows),
      ...script,
    ]);

    const answer = await limitService.countActiveLimits(db, COUNT);

    expect(answer.map(({ settledMicrousd }) => settledMicrousd)).toStrictEqual(
      counted,
    );
    expect(listReads()).toStrictEqual(reads);
  },
);

test('USG-274 a count whose limits cannot be read rejects with the database’s error', async () => {
  const lost = new Error('connection lost');
  const { limitService, db } = setup([{ ...makeLimitsRead([]), answer: lost }]);

  const counting = limitService.countActiveLimits(db, COUNT);

  await expect(counting).rejects.toMatchObject({ cause: lost });
});

test('USG-291 a limit with anything left is answered with the limits that apply, and those alone', async () => {
  const { limitService, db } = setup([
    makeLimitsRead([
      makeStoredLimit({ amount_microusd: '301' }),
      makeStoredLimit({ id: 'image', source: 'image' }),
    ]),
    METER_READ,
  ]);

  const fit = await underLock(db, (tx) => limitService.checkFit(tx, ASKED, AT));

  expect(fit).toMatchObject({ counted: [{ limit: { id: LIMIT } }] });
});

test('USG-291 a limit that is used up refuses, and nothing is written', async () => {
  const { limitService, db, writes } = setup([
    makeLimitsRead([makeStoredLimit({ amount_microusd: '300' })]),
    METER_READ,
  ]);

  const fit = await underLock(db, (tx) => limitService.checkFit(tx, ASKED, AT));

  expect(fit).toStrictEqual({
    kind: 'refused',
    code: 'account_limit_exceeded',
  });
  expect(writes()).toStrictEqual([]);
});
