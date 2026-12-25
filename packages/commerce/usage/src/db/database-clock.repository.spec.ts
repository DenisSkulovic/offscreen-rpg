import { scriptedDatabase } from '@offscreen/db/testing';
import type { ScriptedAnswer } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { DatabaseClockRepository } from './database-clock.repository.js';

const AT = '2026-03-29T12:00:00.000000Z';
/** The periods around `AT`, a day on which the clocks change. */
const PERIODS = {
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

function setup(statement: string, answer: ScriptedAnswer) {
  const { db, queries } = scriptedDatabase([{ statement, answer, times: 1 }]);
  return { clock: new DatabaseClockRepository(), db, queries };
}

test('USG-5 the day, week and month around an instant are read in the platform’s time zone', async () => {
  const { clock, db, queries } = setup("date_trunc('week'", [PERIODS]);

  const calendar = await clock.readCalendar(db, AT);

  expect(calendar).toStrictEqual({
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
  });
  expect(queries()[0]?.values).toStrictEqual([
    AT,
    ...Array.from({ length: 7 }, () => 'Europe/Vilnius'),
  ]);
});

test('USG-5 a calendar that was not read is a defect, never an empty period', async () => {
  const { clock, db } = setup("date_trunc('week'", []);

  const reading = clock.readCalendar(db, AT);

  await expect(reading).rejects.toThrow('the calendar was not read');
});

test('USG-5 a calendar without a bound of a period is a defect, never an empty period', async () => {
  const { month_end: _missing, ...partial } = PERIODS;
  const { clock, db } = setup("date_trunc('week'", [partial]);

  const reading = clock.readCalendar(db, AT);

  await expect(reading).rejects.toThrow('the calendar read has no month_end');
});

test('USG-63 USG-103 the time is the database’s own clock, in the text it gives', async () => {
  const { clock, db } = setup('clock_timestamp()', [{ at: AT }]);

  const at = await clock.readTime(db);

  expect(at).toBe('2026-03-29T12:00:00.000000Z');
});

test('USG-63 without the database’s time nothing goes on', async () => {
  const { clock, db } = setup('clock_timestamp()', []);

  const reading = clock.readTime(db);

  await expect(reading).rejects.toThrow('the clock was not read');
});
