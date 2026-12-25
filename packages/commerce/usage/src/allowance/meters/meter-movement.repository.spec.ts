import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import type { Mode } from '../../input/input-value.schema.js';
import { MeterMovementRepository } from './meter-movement.repository.js';
import type { Position } from './meter.rules.js';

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
function makeMeterMoves(
  mode: Mode,
  { settled, held }: Position,
): readonly unknown[] {
  const moves = SCOPE_KEYS.flatMap((key) => [key, settled, held]);
  return [
    [...moves, mode],
    [...moves, mode, ACCOUNT],
  ];
}

/** Moves one allocation's money; each meter update answers with a meter that settled `settled`. */
async function setup(given: {
  readonly mode?: Mode;
  readonly before: Position | undefined;
  readonly after: Position;
  readonly settled?: string;
}) {
  const { mode = 'scripted', before, after, settled = '0' } = given;
  const { db, queries } = scriptedDatabase([
    { statement: 'INSERT INTO usage_meter (', optional: true },
    {
      statement: /^UPDATE usage_meter AS meter .*account_id IS NULL/,
      answer: [{ id: 'platform-meter', settled }],
      optional: true,
    },
    {
      statement: /^UPDATE usage_meter AS meter .*meter\.account_id = \$/,
      answer: [{ id: 'account-meter', settled }],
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
    meterMovementRepository.moveMeters(tx, { op, route: ROUTE, before, after }),
  );
  const writes = queries().map(({ text, values }) => ({
    table: /(?:INTO|UPDATE)\s+(\w+)/.exec(text)?.[1],
    values,
  }));
  return {
    /** The table each statement writes to, in order. */
    listTables: () => writes.map(({ table }) => table),
    /** The parameters of each statement that writes to `name`. */
    listValues: (name: string) =>
      writes.filter(({ table }) => table === name).map(({ values }) => values),
  };
}

test('USG-38 USG-110 USG-241 a new position counts whole in all five scopes, for the platform and for the account', async () => {
  const position = { held: 24_000n, settled: 0n };

  const { listValues } = await setup({ before: undefined, after: position });

  expect(listValues('usage_meter').slice(1)).toStrictEqual(
    makeMeterMoves('scripted', position),
  );
});

test.each([{ mode: 'scripted' }, { mode: 'live' }] as const)(
  'USG-3 USG-81 USG-83 a movement in $mode creates and changes meters of that mode alone',
  async ({ mode }) => {
    const position = { held: 24_000n, settled: 0n };

    const { listValues } = await setup({
      mode,
      before: undefined,
      after: position,
    });

    const [created = [], ...changed] = listValues('usage_meter');
    const columns = created.filter((_value, place) => place % 6 !== 0);
    expect(columns).toStrictEqual(
      SCOPES.flatMap((scope) => [
        ...[mode, null, ...scope],
        ...[mode, ACCOUNT, ...scope],
      ]),
    );
    expect(changed).toStrictEqual(makeMeterMoves(mode, position));
  },
);

test('USG-38 USG-101 USG-107 USG-241 a settled cost leaves what was held and enters the operation’s day and its own windows', async () => {
  const { listValues } = await setup({
    before: { held: 1000n, settled: 100n },
    after: { held: 850n, settled: 250n },
    settled: '150',
  });

  expect(listValues('usage_meter').slice(1)).toStrictEqual(
    makeMeterMoves('scripted', { held: -150n, settled: 150n }),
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
  const { listValues } = await setup({
    before: { held: 0n, settled: 250n },
    after: { held: 0n, settled: 220n },
    settled: '-30',
  });

  expect(listValues('usage_meter').slice(1)).toStrictEqual(
    makeMeterMoves('scripted', { held: 0n, settled: -30n }),
  );
  expect(listValues('usage_meter_day')).toStrictEqual([
    ['platform-meter', '2026-06-01', 'account-meter', '2026-06-01'],
    ['platform-meter', -30n, 'account-meter', -30n, '2026-06-01'],
  ]);
  expect(listValues('usage_limit_window')).toStrictEqual([
    [-30n, OPERATION, 'llm', 'openrouter', 'model'],
  ]);
});

test('USG-111 money that is only released moves what is held and enters no day and no window', async () => {
  const { listTables, listValues } = await setup({
    before: { held: 200n, settled: 100n },
    after: { held: 0n, settled: 100n },
  });

  expect(listTables()).toStrictEqual([
    'usage_meter',
    'usage_meter',
    'usage_meter',
  ]);
  expect(listValues('usage_meter').slice(1)).toStrictEqual(
    makeMeterMoves('scripted', { held: -200n, settled: 0n }),
  );
});

test('USG-38 an allocation whose money did not move changes no meter', async () => {
  const position = { held: 200n, settled: 100n };

  const { listTables } = await setup({ before: position, after: position });

  expect(listTables()).toStrictEqual([]);
});
