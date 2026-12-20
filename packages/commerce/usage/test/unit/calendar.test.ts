// The calendar periods of USG-5 as the database reads them in Europe/Vilnius, and the per-meter
// sums over them. Scripted database: these tests check the statements sent and how the answers
// are read; the Vilnius boundaries and DST weeks themselves are the integration tests'.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { calendarOf, calendarSums } from '../../src/calendar.js';

const row = {
  day: '2026-03-29',
  week_start: '2026-03-23',
  month_start: '2026-03-01',
  day_start: '2026-03-28T22:00:00.000000Z',
  day_end: '2026-03-29T21:00:00.000000Z',
  week_begin: '2026-03-22T22:00:00.000000Z',
  week_end: '2026-03-29T21:00:00.000000Z',
  month_begin: '2026-02-28T22:00:00.000000Z',
  month_end: '2026-03-31T21:00:00.000000Z',
};

test('USG-5 the day, week and month containing an instant are read in the platform time zone', async () => {
  const at = '2026-03-29T12:00:00.000000Z';
  const scripted = scriptedDatabase(() => [row]);
  try {
    const calendar = await calendarOf(scripted.db, at);
    assert.deepEqual(calendar, {
      day: '2026-03-29',
      weekStart: '2026-03-23',
      monthStart: '2026-03-01',
      periods: {
        day: { start: row.day_start, end: row.day_end },
        week: { start: row.week_begin, end: row.week_end },
        month: { start: row.month_begin, end: row.month_end },
      },
    });
    const statement = scripted.statements[0];
    assert.ok(statement);
    assert.ok(statement.values.includes(at), 'reads at the admission time');
    assert.ok(statement.values.includes('Europe/Vilnius'));
  } finally {
    await scripted.close();
  }
});

test('USG-5 a calendar read that answers nothing is an error, never an empty period', async () => {
  const scripted = scriptedDatabase(() => []);
  try {
    await assert.rejects(
      calendarOf(scripted.db, '2026-03-29T12:00:00.000000Z'),
      /the calendar was not read/,
    );
  } finally {
    await scripted.close();
  }
});

test('USG-5 a calendar read missing a period bound is an error, never an empty period', async () => {
  const { month_end: _missing, ...partial } = row;
  const scripted = scriptedDatabase(() => [partial]);
  try {
    await assert.rejects(
      calendarOf(scripted.db, '2026-03-29T12:00:00.000000Z'),
      /has no month_end/,
    );
  } finally {
    await scripted.close();
  }
});

const calendar = {
  day: '2026-03-29',
  weekStart: '2026-03-23',
  monthStart: '2026-03-01',
  periods: {
    day: { start: row.day_start, end: row.day_end },
    week: { start: row.week_begin, end: row.week_end },
    month: { start: row.month_begin, end: row.month_end },
  },
};

test('USG-6 a calendar limit counts its meter days in the current period, exactly', async () => {
  const meter = '00000000-0000-4000-8000-000000000001';
  const scripted = scriptedDatabase(() => [
    {
      meter_id: meter,
      day_total: '150000',
      week_total: '9223372036854775807',
      month_total: '0',
    },
  ]);
  try {
    const sums = await calendarSums(scripted.db, calendar, [meter]);
    assert.deepEqual(sums.get(meter), {
      day: 150_000n,
      week: 9_223_372_036_854_775_807n,
      month: 0n,
    });
    const statement = scripted.statements[0];
    assert.ok(statement);
    assert.ok(statement.values.includes(meter));
    assert.ok(statement.values.includes(calendar.weekStart));
    assert.ok(statement.values.includes(calendar.monthStart));
  } finally {
    await scripted.close();
  }
});

test('USG-6 with no meter, no meter day is read', async () => {
  const scripted = scriptedDatabase(() => {
    throw new Error('no statement expected');
  });
  try {
    assert.equal((await calendarSums(scripted.db, calendar, [])).size, 0);
    assert.equal(scripted.statements.length, 0);
  } finally {
    await scripted.close();
  }
});
