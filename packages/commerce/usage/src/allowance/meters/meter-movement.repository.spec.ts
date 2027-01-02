import { scriptedDatabase } from '@offscreen/db/testing';
import type { Statement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import type { Mode } from '../../input/input-value.schema.js';
import { MeterMovementRepository } from './meter-movement.repository.js';

const OPERATION = '00000000-0000-4000-8000-0000000000a2';
const ACCOUNT = '00000000-0000-4000-8000-0000000000a3';
const ROUTE = { source: 'llm', provider: 'openrouter', item: 'model' };
const SCOPE_KEYS = [
  '\u001F\u001F',
  '\u001Fopenrouter\u001F',
  'llm\u001F\u001F',
  'llm\u001Fopenrouter\u001F',
  'llm\u001Fopenrouter\u001Fmodel',
];
/** The five scopes of `ROUTE`, as columns of a meter. */
const SCOPES = [
  [null, null, null],
  [null, 'openrouter', null],
  ['llm', null, null],
  ['llm', 'openrouter', null],
  ['llm', 'openrouter', 'model'],
];

/** Answers an update of meters with each scope it names, its meter called by payer and scope. */
function answerMeters(payer: string) {
  return ({ values }: Statement) =>
    values.flatMap((value) =>
      typeof value === 'string' && SCOPE_KEYS.includes(value)
        ? [{ id: `${payer} ${value}`, scope_key: value }]
        : [],
    );
}

/** Adds what each of `settled` says that one call of the operation settled. */
async function setup(given: {
  readonly mode?: Mode;
  readonly settled: readonly bigint[];
}) {
  const { mode = 'scripted', settled } = given;
  const { db, queries } = scriptedDatabase([
    { statement: 'INSERT INTO usage_meter (', optional: true },
    {
      statement: /UPDATE usage_meter AS meter/,
      answer: (statement) =>
        answerMeters(
          statement.text.includes('account_id IS NULL') ? 'platform' : 'own',
        )(statement),
      optional: true,
    },
    { statement: 'INSERT INTO usage_meter_day', optional: true },
    { statement: 'UPDATE usage_meter_day', optional: true },
    { statement: /UPDATE usage_limit_window/, optional: true },
  ]);
  const op = {
    id: OPERATION,
    mode,
    accountId: ACCOUNT,
    openedDay: '2026-06-01',
  };
  const meterMovementRepository = new MeterMovementRepository();
  await db.transaction((tx) =>
    meterMovementRepository.addMovements(
      tx,
      settled.map((amount) => ({ op, route: ROUTE, settled: amount })),
    ),
  );
  const writes = queries().map(({ text, values }) => ({
    text,
    table: /(?:INSERT INTO|UPDATE)\s+(usage_\w+)/.exec(text)?.[1],
    values,
  }));
  return {
    /** Every statement, as sent. */
    statements: () => writes.map(({ text }) => text),
    /** The table each statement writes to, in order. */
    listTables: () => writes.map(({ table }) => table),
    /** The parameters of each statement that writes to `name`. */
    listValues: (name: string) =>
      writes.filter(({ table }) => table === name).map(({ values }) => values),
  };
}

test('USG-321 what several calls settled is added to each total once: the platform’s meters, the account’s, their days and the windows', async () => {
  const { listTables, listValues } = await setup({ settled: [100n, 50n] });

  expect(listTables()).toStrictEqual([
    'usage_meter',
    'usage_meter',
    'usage_meter',
    'usage_meter_day',
    'usage_meter_day',
    'usage_limit_window',
  ]);
  const gains = SCOPE_KEYS.flatMap((key) => [key, 150n]);
  expect(listValues('usage_meter').slice(1)).toStrictEqual([
    [...gains, 'scripted'],
    [...gains, 'scripted', ACCOUNT],
  ]);
});

test('USG-328 each total is changed in part 0 alone', async () => {
  const { statements } = await setup({ settled: [150n] });

  const changes = statements().filter((text) =>
    text.includes('UPDATE usage_meter AS meter'),
  );
  expect(
    changes.map((text) => text.includes('usage_meter.part = 0')),
  ).toStrictEqual([true, true]);
});

test('USG-299 USG-300 no statement of a movement names the held column', async () => {
  const { statements } = await setup({ settled: [150n] });

  expect(statements().filter((text) => text.includes('held_'))).toStrictEqual(
    [],
  );
});

test.each([{ mode: 'scripted' }, { mode: 'live' }] as const)(
  'USG-3 USG-81 USG-83 a movement in $mode creates and changes meters of that mode alone',
  async ({ mode }) => {
    const { listValues } = await setup({ mode, settled: [24_000n] });

    const [created = [], ...changed] = listValues('usage_meter');
    const columns = created.filter((_value, place) => place % 6 !== 0);
    expect(columns).toStrictEqual(
      [null, ACCOUNT].flatMap((payer) =>
        SCOPES.flatMap((scope) => [mode, payer, ...scope]),
      ),
    );
    expect(changed.map((values) => values[10])).toStrictEqual([mode, mode]);
  },
);

test.each([{ settled: 150n }, { settled: -30n }])(
  'USG-38 USG-108 USG-178 USG-179 USG-241 $settled moves the meters, the operation’s day and its own windows',
  async ({ settled }) => {
    const { listValues } = await setup({ settled: [settled] });

    const meters = ['platform', 'own'].flatMap((payer) =>
      SCOPE_KEYS.map((key) => `${payer} ${key}`),
    );
    expect(listValues('usage_meter_day')).toStrictEqual([
      meters.flatMap((meter) => [meter, '2026-06-01']),
      meters.flatMap((meter) => [meter, '2026-06-01', settled]),
    ]);
    expect(listValues('usage_limit_window')).toStrictEqual([
      [OPERATION, 'llm', 'openrouter', 'model', settled],
    ]);
  },
);

test('USG-38 USG-111 USG-299 a transaction that settled nothing asks nothing of the totals', async () => {
  const { listTables } = await setup({ settled: [] });

  expect(listTables()).toStrictEqual([]);
});
