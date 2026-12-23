// The calendar periods of USG-5 as the database reads them in Europe/Vilnius. Scripted database:
// these tests check the statements sent and how the answers are read; the Vilnius boundaries and
// DST weeks themselves are the integration tests'.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { DatabaseClockRepository } from './database-clock.repository.js';

const clock = new DatabaseClockRepository();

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

/** The one query that reads the calendar periods. */
const CALENDAR = "date_trunc('week'";

test('USG-5 the day, week and month containing an instant are read in the platform time zone', async () => {
  const at = '2026-03-29T12:00:00.000000Z';
  const scripted = scriptedDatabase([
    { statement: CALENDAR, values: [at, 'Europe/Vilnius'], answer: [row] },
  ]);
  const calendar = await clock.readCalendar(scripted.db, at);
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
});

test('USG-5 a calendar read that answers nothing is an error, never an empty period', async () => {
  const scripted = scriptedDatabase([{ statement: CALENDAR }]);
  await assert.rejects(
    clock.readCalendar(scripted.db, '2026-03-29T12:00:00.000000Z'),
    /the calendar was not read/,
  );
});

test('USG-5 a calendar read missing a period bound is an error, never an empty period', async () => {
  const { month_end: _missing, ...partial } = row;
  const scripted = scriptedDatabase([
    { statement: CALENDAR, answer: [partial] },
  ]);
  await assert.rejects(
    clock.readCalendar(scripted.db, '2026-03-29T12:00:00.000000Z'),
    /has no month_end/,
  );
});

test('USG-63 no admission goes on without the database’s time', async () => {
  await assert.rejects(
    clock.readTime(scriptedDatabase([{ statement: 'clock_timestamp()' }]).db),
    /the clock was not read/,
  );
});
