import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { PLATFORM_TIME_ZONE } from './calendar.types.js';
import type { Calendar } from './calendar.types.js';
import { iso } from './instant-text.mapper.js';

/** The database's time: the moment now, and the platform's calendar around a moment. */
export class DatabaseClockRepository {
  /** The database's `clock_timestamp` as ISO text; a change reads it once, under Usage's lock (USG-63). */
  async readTime(db: Executor): Promise<string> {
    const { rows } = await db.execute<{ readonly at: string }>(sql`
      SELECT
        ${iso(sql`clock_timestamp()`)} AS at
    `);
    const [row] = rows;
    if (row === undefined) {
      throw new Error('the clock was not read');
    }
    return row.at;
  }

  /** The platform's day, ISO week and month containing `at`, as dates and as instants (USG-5). */
  async readCalendar(db: Executor, at: string): Promise<Calendar> {
    const { rows } = await db.execute<Record<string, string>>(sql`
      WITH
        local_day AS (
          SELECT
            (
              ${at}::timestamptz AT TIME ZONE ${PLATFORM_TIME_ZONE}
            )::date AS today
        ),
        period_start AS (
          SELECT
            today,
            date_trunc('week', today::timestamp)::date AS monday,
            date_trunc('month', today::timestamp)::date AS month_first
          FROM
            local_day
        )
      SELECT
        today::text AS "day",
        monday::text AS week_start,
        month_first::text AS month_start,
        ${this.toMidnight(sql`today`)} AS day_start,
        ${this.toMidnight(sql`today + 1`)} AS day_end,
        ${this.toMidnight(sql`monday`)} AS week_begin,
        ${this.toMidnight(sql`monday + 7`)} AS week_end,
        ${this.toMidnight(sql`month_first`)} AS month_begin,
        ${this.toMidnight(sql`month_first + interval '1 month'`)} AS month_end
      FROM
        period_start
    `);
    const [row] = rows;
    if (row === undefined) {
      throw new Error('the calendar was not read');
    }
    return this.toCalendar(row);
  }

  /** The instant a date begins in the platform's time zone. */
  private toMidnight(date: SQL): SQL {
    return iso(sql`(${date})::timestamp AT TIME ZONE ${PLATFORM_TIME_ZONE}`);
  }

  private toCalendar(row: Readonly<Record<string, string>>): Calendar {
    const read = (name: string): string => {
      const value = row[name];
      if (value === undefined) {
        throw new Error(`the calendar read has no ${name}`);
      }
      return value;
    };
    return {
      day: read('day'),
      weekStart: read('week_start'),
      monthStart: read('month_start'),
      periods: {
        day: { start: read('day_start'), end: read('day_end') },
        week: { start: read('week_begin'), end: read('week_end') },
        month: { start: read('month_begin'), end: read('month_end') },
      },
    };
  }
}
