import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { PLATFORM_TIME_ZONE, type Calendar } from './calendar.types.js';
import { iso } from './instant-text.mapper.js';

/** The database's time: the moment now, and the platform's calendar around a moment. */
export class DatabaseClockRepository {
  /** The database's `clock_timestamp` as ISO text. A change reads it once, under the finance lock. */
  async readTime(db: Executor): Promise<string> {
    const { rows } = await db.execute<{ at: string }>(
      sql`select ${iso(sql`clock_timestamp()`)} as at`,
    );
    const [row] = rows;
    if (row === undefined) {
      throw new Error('the clock was not read');
    }
    return row.at;
  }

  /** The Vilnius day, ISO week and month containing `at`, as dates and as instants. */
  async readCalendar(db: Executor, at: string): Promise<Calendar> {
    const instant = (date: SQL) =>
      iso(sql`(${date})::timestamp at time zone ${PLATFORM_TIME_ZONE}`);
    const { rows } = await db.execute<Record<string, string>>(sql`
    select d::text as day, wk::text as week_start, mo::text as month_start,
      ${instant(sql`d`)} as day_start, ${instant(sql`d + 1`)} as day_end,
      ${instant(sql`wk`)} as week_begin, ${instant(sql`wk + 7`)} as week_end,
      ${instant(sql`mo`)} as month_begin, ${instant(sql`mo + interval '1 month'`)} as month_end
    from (select (${at}::timestamptz at time zone ${PLATFORM_TIME_ZONE})::date as d) p,
      lateral (select date_trunc('week', d::timestamp)::date as wk,
                      date_trunc('month', d::timestamp)::date as mo) b`);
    const [row] = rows;
    if (row === undefined) {
      throw new Error('the calendar was not read');
    }
    const text = (name: string): string => {
      const value = row[name];
      if (value === undefined) {
        throw new Error(`the calendar read has no ${name}`);
      }
      return value;
    };
    return {
      day: text('day'),
      weekStart: text('week_start'),
      monthStart: text('month_start'),
      periods: {
        day: { start: text('day_start'), end: text('day_end') },
        week: { start: text('week_begin'), end: text('week_end') },
        month: { start: text('month_begin'), end: text('month_end') },
      },
    };
  }
}
