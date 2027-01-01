import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import type { Mode } from '../../input/input-value.schema.js';
import { MeterMovementRepository } from './meter-movement.repository.js';

const OPERATION = '00000000-0000-4000-8000-0000000000a2';
const ACCOUNT = '00000000-0000-4000-8000-0000000000a3';
const ROUTE = { source: 'llm', provider: 'openrouter', item: 'model' };
const SCOPE_KEYS = [
  '\u001F\u001F',
  'llm\u001F\u001F',
  '\u001Fopenrouter\u001F',
  'llm\u001Fopenrouter\u001F',
  'llm\u001Fopenrouter\u001Fmodel',
];
/** The five scopes of `ROUTE`, as columns of a meter. */
const SCOPES = [
  [null, null, null],
  ['llm', null, null],
  [null, 'openrouter', null],
  ['llm', 'openrouter', null],
  ['llm', 'openrouter', 'model'],
];

/** The parameters of each update of meters: what each scope moved by, the mode and the payer. */
function makeMeterMoves(mode: Mode, settled: bigint): readonly unknown[] {
  const moves = SCOPE_KEYS.flatMap((key) => [key, settled]);
  return [
    [...moves, mode],
    [...moves, mode, ACCOUNT],
  ];
}

/** Moves one allocation's money; each meter update answers with a meter that settled `settled`. */
async function setup(given: {
  readonly mode?: Mode;
  readonly settled: bigint;
}) {
  const { mode = 'scripted', settled } = given;
  const answered = String(settled);
  const { db, queries } = scriptedDatabase([
    { statement: 'INSERT INTO usage_meter (', optional: true },
    {
      statement: /^UPDATE usage_meter AS meter .*account_id IS NULL/,
      answer: [{ id: 'platform-meter', settled: answered }],
      optional: true,
    },
    {
      statement: /^UPDATE usage_meter AS meter .*meter\.account_id = \$/,
      answer: [{ id: 'account-meter', settled: answered }],
      optional: true,
    },
    { statement: 'INSERT INTO usage_meter_day', optional: true },
    { statement: 'UPDATE usage_meter_day', optional: true },
    { statement: 'UPDATE usage_limit_window', optional: true },
  ]);
  const op = {
    id: OPERATION,
    mode,
    accountId: ACCOUNT,
    openedDay: '2026-06-01',
  };
  const meterMovementRepository = new MeterMovementRepository();
  await db.transaction((tx) =>
    meterMovementRepository.moveMeters(tx, { op, route: ROUTE, settled }),
  );
  const writes = queries().map(({ text, values }) => ({
    text,
    table: /(?:INTO|UPDATE)\s+(\w+)/.exec(text)?.[1],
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

test('USG-38 USG-241 a settled cost counts whole in all five scopes, for the platform and for the account', async () => {
  const { listValues } = await setup({ settled: 24_000n });

  expect(listValues('usage_meter').slice(1)).toStrictEqual(
    makeMeterMoves('scripted', 24_000n),
  );
});

test('USG-299 USG-300 no statement of a movement names the held column', async () => {
  const { statements } = await setup({ settled: 150n });

  expect(statements().filter((text) => text.includes('held'))).toStrictEqual(
    [],
  );
});

test.each([{ mode: 'scripted' }, { mode: 'live' }] as const)(
  'USG-3 USG-81 USG-83 a movement in $mode creates and changes meters of that mode alone',
  async ({ mode }) => {
    const { listValues } = await setup({ mode, settled: 24_000n });

    const [created = [], ...changed] = listValues('usage_meter');
    const columns = created.filter((_value, place) => place % 6 !== 0);
    expect(columns).toStrictEqual(
      SCOPES.flatMap((scope) => [
        ...[mode, null, ...scope],
        ...[mode, ACCOUNT, ...scope],
      ]),
    );
    expect(changed).toStrictEqual(makeMeterMoves(mode, 24_000n));
  },
);

test('USG-38 USG-108 USG-241 a settled cost enters the operation’s day and its own windows', async () => {
  const { listValues } = await setup({ settled: 150n });

  expect(listValues('usage_meter').slice(1)).toStrictEqual(
    makeMeterMoves('scripted', 150n),
  );
  expect(listValues('usage_meter_day')).toStrictEqual([
    ['platform-meter', '2026-06-01', 'account-meter', '2026-06-01'],
    ['platform-meter', 150n, 'account-meter', 150n, '2026-06-01'],
  ]);
  expect(listValues('usage_limit_window')).toStrictEqual([
    [150n, OPERATION, 'llm', 'openrouter', 'model'],
  ]);
});

test('USG-178 USG-179 a correction down takes the difference from the meters, the operation’s day and its own windows', async () => {
  const { listValues } = await setup({ settled: -30n });

  expect(listValues('usage_meter').slice(1)).toStrictEqual(
    makeMeterMoves('scripted', -30n),
  );
  expect(listValues('usage_meter_day')).toStrictEqual([
    ['platform-meter', '2026-06-01', 'account-meter', '2026-06-01'],
    ['platform-meter', -30n, 'account-meter', -30n, '2026-06-01'],
  ]);
  expect(listValues('usage_limit_window')).toStrictEqual([
    [-30n, OPERATION, 'llm', 'openrouter', 'model'],
  ]);
});

test('USG-38 USG-111 USG-299 money that did not settle changes no total', async () => {
  const { listTables } = await setup({ settled: 0n });

  expect(listTables()).toStrictEqual([]);
});
