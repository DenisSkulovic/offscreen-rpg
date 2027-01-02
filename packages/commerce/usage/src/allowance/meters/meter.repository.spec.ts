import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { MeterRepository } from './meter.repository.js';

const METER = '00000000-0000-4000-8000-000000000001';
const ACCOUNT = '00000000-0000-4000-8000-000000000002';
const CALENDAR = {
  day: '2026-03-29',
  weekStart: '2026-03-23',
  monthStart: '2026-03-01',
  periods: {
    day: {
      start: '2026-03-28T22:00:00.000000Z',
      end: '2026-03-29T21:00:00.000000Z',
    },
    week: {
      start: '2026-03-22T22:00:00.000000Z',
      end: '2026-03-29T21:00:00.000000Z',
    },
    month: {
      start: '2026-02-28T22:00:00.000000Z',
      end: '2026-03-31T21:00:00.000000Z',
    },
  },
};
const EVERYTHING = { source: null, provider: null, item: null };
const SOURCE = { ...EVERYTHING, source: 'llm' };

const OTHER_PART = '00000000-0000-4000-8000-000000000003';

function makeMeterRow(
  accountId: string | null,
  settled: string,
  ids: readonly string[] = [METER],
) {
  return {
    ids,
    account_id: accountId,
    scope_key: '\u001F\u001F',
    settled,
  };
}

test('USG-81 USG-241 USG-327 the meters of the payer and the platform are read in one mode, each scope asked once', async () => {
  const { db, queries } = scriptedDatabase([
    {
      statement: 'FROM usage_meter WHERE',
      answer: [
        makeMeterRow(null, '9223372036854775807', [METER, OTHER_PART]),
        makeMeterRow(ACCOUNT, '300'),
      ],
      times: 1,
    },
  ]);

  const meters = await new MeterRepository().readMeters(
    db,
    { mode: 'live', accountId: ACCOUNT },
    [EVERYTHING, SOURCE, EVERYTHING],
  );

  expect(meters).toStrictEqual(
    new Map([
      [
        '|\u001F\u001F',
        { ids: [METER, OTHER_PART], settled: 9_223_372_036_854_775_807n },
      ],
      [`${ACCOUNT}|\u001F\u001F`, { ids: [METER], settled: 300n }],
    ]),
  );
  expect(queries().map(({ values }) => values)).toStrictEqual([
    ['live', ACCOUNT, '\u001F\u001F', 'llm\u001F\u001F'],
  ]);
});

test('USG-41 USG-292 the settled sums of the current day, week and month are read exactly', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'FROM usage_meter_day',
      values: [METER, CALENDAR.day, CALENDAR.weekStart, CALENDAR.monthStart],
      answer: [
        {
          meter_id: METER,
          day_total: '150000',
          week_total: '9223372036854775807',
          month_total: '0',
        },
      ],
      times: 1,
    },
  ]);

  const sums = await new MeterRepository().readSettledSums(db, CALENDAR, [
    METER,
  ]);

  expect(sums).toStrictEqual(
    new Map([
      [METER, { day: 150_000n, week: 9_223_372_036_854_775_807n, month: 0n }],
    ]),
  );
});

test('USG-292 with no meter, no meter day is read', async () => {
  const { db, statements } = scriptedDatabase();

  const sums = await new MeterRepository().readSettledSums(db, CALENDAR, []);

  expect(sums).toStrictEqual(new Map());
  expect(statements).toStrictEqual([]);
});
