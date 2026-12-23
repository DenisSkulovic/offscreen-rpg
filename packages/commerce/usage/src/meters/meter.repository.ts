import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { iso } from '../db/instant-text.mapper.js';
import type { Mode } from '../finance/usage-value.schema.js';
import {
  buildMeterKey,
  buildScopeKey,
  listScopes,
  PLATFORM_TIME_ZONE,
  type MeterMoney,
  type Position,
  type Route,
  type Scope,
} from './meter.rules.js';

/** The platform's calendar periods around an instant (USG-5). */
export interface Calendar {
  readonly day: string;
  readonly weekStart: string;
  readonly monthStart: string;
  readonly periods: Record<
    'day' | 'week' | 'month',
    { readonly start: string; readonly end: string }
  >;
}

/** The operation facts a movement is attributed by. */
export interface MovingOperation {
  readonly id: string;
  readonly mode: Mode;
  readonly accountId: string;
  readonly openedDay: string;
}

interface MeterDelta {
  readonly accountId: string | null;
  readonly scope: Scope;
  readonly settled: bigint;
  readonly held: bigint;
}

const payerIs = (accountId: string | null): SQL =>
  accountId === null
    ? sql`m.account_id is null`
    : sql`m.account_id = ${accountId}`;

/** One allocation's change of position within an operation. */
export interface Movement {
  readonly op: MovingOperation;
  readonly route: Route;
  readonly before: Position | undefined;
  readonly after: Position;
}

/*
 * Moving money: the one place meters, meter days and elapsed windows change (USG-38).
 * Every transition of an allocation (open, reserve, release, settle, close, operator
 * resolution) states the allocation's position before and after, and `moveMeters` applies
 * the difference to the ten meters its route touches, in the same transaction.
 * Limits are counted from the same meters and their days.
 */
export class MeterRepository {
  /** Moves the meters by the difference between an allocation's two positions. */
  async moveMeters(
    tx: Tx,
    { op, route, before, after }: Movement,
  ): Promise<void> {
    const held = after.held - (before?.held ?? 0n);
    const settled = after.settled - (before?.settled ?? 0n);
    const deltas = listScopes(route).flatMap((scope) => [
      { accountId: null, scope, settled, held },
      { accountId: op.accountId, scope, settled, held },
    ]);
    const changed = deltas.filter((d) => d.settled !== 0n || d.held !== 0n);
    if (changed.length === 0) {
      return;
    }
    const meters = await this.addToMeters(tx, op.mode, changed);
    await this.addToDays(tx, op.openedDay, meters);
    if (settled !== 0n) {
      await this.addToWindows(tx, op.id, route, settled);
    }
  }

  /** Adds each delta to its meter, creating the meter first, and returns every meter's id. */
  private async addToMeters(
    tx: Tx,
    mode: Mode,
    deltas: readonly MeterDelta[],
  ): Promise<{ id: string; settled: bigint }[]> {
    // CHECKs apply to a proposed insert row before ON CONFLICT, so a negative delta cannot
    // ride an upsert: create the missing meters at zero, then add the deltas.
    await tx.execute(sql`
    insert into usage_meter (id, mode, account_id, source, provider, item, settled_microusd, held_microusd)
    values ${sql.join(
      deltas.map(
        (d) =>
          sql`(${randomUUID()}::uuid, ${mode}, ${d.accountId}::uuid, ${d.scope.source}, ${d.scope.provider}, ${d.scope.item}, 0, 0)`,
      ),
      sql`, `,
    )}
    on conflict do nothing`);
    const moved: { id: string; settled: bigint }[] = [];
    for (const accountId of new Set(deltas.map((d) => d.accountId))) {
      const values = sql.join(
        deltas
          .filter((d) => d.accountId === accountId)
          .map(
            (d) =>
              sql`(${buildScopeKey(d.scope)}::text, ${d.settled}::bigint, ${d.held}::bigint)`,
          ),
        sql`, `,
      );
      const { rows } = await tx.execute<{ id: string; settled: string }>(sql`
      update usage_meter m
      set settled_microusd = m.settled_microusd + v.settled,
          held_microusd = m.held_microusd + v.held
      from (values ${values}) as v(scope_key, settled, held)
      where m.mode = ${mode} and ${payerIs(accountId)} and m.scope_key = v.scope_key
      returning m.id::text as id, v.settled::text as settled`);
      moved.push(
        ...rows.map((r) => ({ id: r.id, settled: BigInt(r.settled) })),
      );
    }
    return moved;
  }

  private async addToDays(
    tx: Tx,
    day: string,
    meters: readonly { id: string; settled: bigint }[],
  ): Promise<void> {
    const changed = meters.filter((m) => m.settled !== 0n);
    if (changed.length === 0) {
      return;
    }
    await tx.execute(sql`
    insert into usage_meter_day (meter_id, day, settled_microusd)
    values ${sql.join(
      changed.map((m) => sql`(${m.id}::uuid, ${day}::date, 0)`),
      sql`, `,
    )}
    on conflict do nothing`);
    await tx.execute(sql`
    update usage_meter_day d
    set settled_microusd = d.settled_microusd + v.settled
    from (values ${sql.join(
      changed.map((m) => sql`(${m.id}::uuid, ${m.settled}::bigint)`),
      sql`, `,
    )}) as v(meter_id, settled)
    where d.meter_id = v.meter_id and d.day = ${day}::date`);
  }

  /**
   * The elapsed windows recorded for the operation whose limit's scope is one of the route's
   * five scopes receive the account's settled delta, and no other window does.
   */
  private async addToWindows(
    tx: Tx,
    operationId: string,
    route: Route,
    delta: bigint,
  ): Promise<void> {
    await tx.execute(sql`
    update usage_limit_window w
    set settled_microusd = w.settled_microusd + ${delta}::bigint
    from usage_operation_window ow
    join usage_limit l on l.id = ow.limit_id
    where ow.operation_id = ${operationId}
      and w.limit_id = ow.limit_id and w.starts_at = ow.starts_at
      and (l.source is null or l.source = ${route.source})
      and (l.provider is null or l.provider = ${route.provider})
      and (l.item is null or l.item = ${route.item})`);
  }

  /** The platform's and the account's meters of these scopes, by `buildMeterKey`. */
  async readMeters(
    db: Executor,
    mode: Mode,
    accountId: string | null,
    scopes: readonly Scope[],
  ): Promise<Map<string, MeterMoney>> {
    const keys = [...new Set(scopes.map(buildScopeKey))];
    const { rows } = await db.execute<{
      id: string;
      account_id: string | null;
      scope_key: string;
      settled: string;
      held: string;
    }>(sql`
    select id::text, account_id::text, scope_key, settled_microusd::text as settled, held_microusd::text as held
    from usage_meter
    where mode = ${mode} and (account_id is null or account_id = ${accountId})
      and scope_key in (${sql.join(
        keys.map((key) => sql`${key}`),
        sql`, `,
      )})`);
    return new Map(
      rows.map((row) => [
        buildMeterKey(row.account_id, row.scope_key),
        { id: row.id, settled: BigInt(row.settled), held: BigInt(row.held) },
      ]),
    );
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

  /** The settled money of each meter in the current day, week and month (at most 31 rows each). */
  async readSettledSums(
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
}
