import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { PLATFORM_TIME_ZONE } from './meters/meter.rules.js';

/* The platform's calendar periods (USG-5) and what a meter settled in them. */

/** An instant as ISO 8601 text with microseconds, which PostgreSQL reads back exactly. */
export const iso = (expression: SQL): SQL =>
  sql`to_char(${expression} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export interface Calendar {
  readonly day: string;
  readonly weekStart: string;
  readonly monthStart: string;
  readonly periods: Record<
    'day' | 'week' | 'month',
    { readonly start: string; readonly end: string }
  >;
}

/** The Vilnius day, ISO week and month containing `at`, as dates and as instants. */
export async function calendarOf(db: Executor, at: string): Promise<Calendar> {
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

/** The settled money of each meter in the current day, week and month (at most 31 rows each). */
export async function calendarSums(
  db: Executor,
  calendar: Calendar,
  meterIds: readonly string[],
): Promise<Map<string, Record<'day' | 'week' | 'month', bigint>>> {
  if (meterIds.length === 0) {
    return new Map();
  }
  const { rows } = await db.execute<{
    meter_id: string;
    day_total: string;
    week_total: string;
    month_total: string;
  }>(sql`
    select meter_id::text,
      coalesce(sum(settled_microusd) filter (where day = ${calendar.day}::date), 0)::text as day_total,
      coalesce(sum(settled_microusd) filter (where day >= ${calendar.weekStart}::date and day < ${calendar.weekStart}::date + 7), 0)::text as week_total,
      coalesce(sum(settled_microusd) filter (where day >= ${calendar.monthStart}::date and day < ${calendar.monthStart}::date + interval '1 month'), 0)::text as month_total
    from usage_meter_day
    where meter_id in (${sql.join(
      meterIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )})
      and day >= least(${calendar.weekStart}::date, ${calendar.monthStart}::date)
      and day < greatest(${calendar.weekStart}::date + 7, ${calendar.monthStart}::date + interval '1 month')
    group by meter_id`);
  return new Map(
    rows.map((row) => [
      row.meter_id,
      {
        day: BigInt(row.day_total),
        week: BigInt(row.week_total),
        month: BigInt(row.month_total),
      },
    ]),
  );
}
