// The per-meter sums over the calendar periods, and what a movement writes to the meters. Scripted
// database: these tests check the statements sent and how the answers are read; that the SQL finds
// and changes the right rows is the integration tests'.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase, type Statement } from '@offscreen/db/testing';
import { MeterRepository } from './meter.repository.js';

const meters = new MeterRepository();

const calendar = {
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

test('USG-6 a calendar limit counts its meter days in the current period, exactly', async () => {
  const meter = '00000000-0000-4000-8000-000000000001';
  const scripted = scriptedDatabase([
    {
      statement: 'from usage_meter_day',
      values: [meter, calendar.weekStart, calendar.monthStart],
      answer: [
        {
          meter_id: meter,
          day_total: '150000',
          week_total: '9223372036854775807',
          month_total: '0',
        },
      ],
    },
  ]);
  const sums = await meters.readSettledSums(scripted.db, calendar, [meter]);
  assert.deepEqual(sums.get(meter), {
    day: 150_000n,
    week: 9_223_372_036_854_775_807n,
    month: 0n,
  });
});

test('USG-6 with no meter, no meter day is read', async () => {
  const scripted = scriptedDatabase();
  assert.equal(
    (await meters.readSettledSums(scripted.db, calendar, [])).size,
    0,
  );
  assert.equal(scripted.statements.length, 0);
});

const OPERATION = '00000000-0000-4000-8000-0000000000a2';
const route = { source: 'llm', provider: 'openrouter', item: 'model' };
const holds = (statement: Statement | undefined, value: unknown) =>
  statement?.values.map(String).includes(String(value)) ?? false;

test('USG-38 a position that did not exist before counts whole in every scope', async () => {
  const { db, statements } = scriptedDatabase([
    { statement: 'insert into usage_meter' },
    { statement: 'update usage_meter m' },
  ]);
  await db.transaction((tx) =>
    meters.moveMeters(tx, {
      op: {
        id: OPERATION,
        mode: 'scripted',
        accountId: OPERATION,
        openedDay: '2026-06-01',
      },
      route,
      before: undefined,
      after: { held: 24000n, settled: 0n },
    }),
  );
  const moved = statements.filter((s) =>
    s.text.includes('update usage_meter m'),
  );
  assert.equal(moved.length, 2);
  assert.ok(moved.every((s) => holds(s, 24000)));
});
