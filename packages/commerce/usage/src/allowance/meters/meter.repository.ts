import { sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import type { Calendar } from '../../db/calendar.types.js';
import type { Mode } from '../../input/input-value.schema.js';
import { buildMeterKey, buildScopeKey } from './meter.rules.js';
import type { CalendarSums, MeterMoney, Scope } from './meter.rules.js';

interface MeterRow extends Record<string, unknown> {
  readonly ids: readonly string[];
  readonly account_id: string | null;
  readonly scope_key: string;
  readonly settled: string;
}

interface CalendarSumsRow extends Record<string, unknown> {
  readonly meter_id: string;
  readonly day_total: string;
  readonly week_total: string;
  readonly month_total: string;
}

/** The stored totals per payer and scope, which limits are counted from (USG-292). */
export class MeterRepository {
  /** The platform's and the account's meters of these scopes, by `buildMeterKey`. */
  async readMeters(
    db: Executor,
    payer: { readonly mode: Mode; readonly accountId: string | null },
    scopes: readonly Scope[],
  ): Promise<ReadonlyMap<string, MeterMoney>> {
    const scopeKeys = sql.join(
      [...new Set(scopes.map(buildScopeKey))].map((key) => sql`${key}`),
      sql`, `,
    );
    // A total is the sum of its parts (USG-327).
    const { rows } = await db.execute<MeterRow>(sql`
      SELECT
        array_agg(id::text) AS ids,
        account_id::text AS account_id,
        scope_key,
        sum(settled_microusd)::text AS settled
      FROM
        usage_meter
      WHERE
        mode = ${payer.mode}
        AND (
          account_id IS NULL
          OR account_id = ${payer.accountId}
        )
        AND scope_key IN (${scopeKeys})
      GROUP BY
        account_id,
        scope_key
    `);
    return new Map(
      rows.map((row) => [
        buildMeterKey(row.account_id, row.scope_key),
        { ids: row.ids, settled: BigInt(row.settled) },
      ]),
    );
  }

  /** The settled money of each row of a meter in the current day, week and month (at most 31 days each). */
  async readSettledSums(
    db: Executor,
    calendar: Calendar,
    meterIds: readonly string[],
  ): Promise<ReadonlyMap<string, CalendarSums>> {
    if (meterIds.length === 0) {
      return new Map();
    }
    const { day, weekStart, monthStart } = calendar;
    const ids = sql.join(
      meterIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    );
    const { rows } = await db.execute<CalendarSumsRow>(sql`
      SELECT
        meter_id::text AS meter_id,
        coalesce(
          sum(settled_microusd) FILTER (
            WHERE
              "day" = ${day}::date
          ),
          0
        )::text AS day_total,
        coalesce(
          sum(settled_microusd) FILTER (
            WHERE
              "day" >= ${weekStart}::date
              AND "day" < ${weekStart}::date + 7
          ),
          0
        )::text AS week_total,
        coalesce(
          sum(settled_microusd) FILTER (
            WHERE
              "day" >= ${monthStart}::date
              AND "day" < ${monthStart}::date + interval '1 month'
          ),
          0
        )::text AS month_total
      FROM
        usage_meter_day
      WHERE
        meter_id IN (${ids})
        AND "day" >= least(
          ${weekStart}::date,
          ${monthStart}::date
        )
        AND "day" < greatest(
          ${weekStart}::date + 7,
          ${monthStart}::date + interval '1 month'
        )
      GROUP BY
        meter_id
    `);
    return new Map(rows.map((row) => [row.meter_id, this.toCalendarSums(row)]));
  }

  private toCalendarSums(row: CalendarSumsRow): CalendarSums {
    return {
      day: BigInt(row.day_total),
      week: BigInt(row.week_total),
      month: BigInt(row.month_total),
    };
  }
}
