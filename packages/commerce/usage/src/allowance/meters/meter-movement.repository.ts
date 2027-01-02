import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { buildScopeKey } from './meter.rules.js';
import { addUpGains, groupByPayer } from './movement.rules.js';
import type { MeterGain, Movement, PayerGains } from './movement.rules.js';

/** What one stored meter gains on one day. */
interface DayGain {
  readonly meterId: string;
  readonly day: string;
  readonly settled: bigint;
}

/**
 * The one place meters, meter days and elapsed windows change (USG-38). Only what a settlement or a
 * correction moved changes them (USG-299), once in a transaction and after its body (USG-321).
 */
export class MeterMovementRepository {
  /** Adds the settled amounts, below zero for a correction downwards, to all that counts them. */
  async addMovements(tx: Tx, movements: readonly Movement[]): Promise<void> {
    if (movements.length === 0) {
      return;
    }
    const gains = addUpGains(movements);
    await this.insertMissingMeters(tx, gains);
    await this.addToDays(tx, await this.addToMeters(tx, gains));
    await this.addToWindows(tx, movements);
  }

  /**
   * Creates the meters that do not exist yet at zero. A CHECK applies to a proposed row before ON
   * CONFLICT does, so a negative gain cannot ride an upsert.
   */
  private async insertMissingMeters(
    tx: Tx,
    gains: readonly MeterGain[],
  ): Promise<void> {
    const meters = sql.join(
      gains.map(
        ({ accountId, mode, scope }) =>
          sql`(${randomUUID()}::uuid, ${mode}, ${accountId}::uuid, ${scope.source}, ${scope.provider}, ${scope.item}, 0)`,
      ),
      sql`, `,
    );
    await tx.execute(sql`
      INSERT INTO
        usage_meter (
          id,
          mode,
          account_id,
          source,
          provider,
          item,
          settled_microusd
        )
      VALUES
        ${meters}
      ON CONFLICT DO NOTHING
    `);
  }

  /** Adds each gain to its meter, one payer after another, and returns what each meter gained by day. */
  private async addToMeters(
    tx: Tx,
    gains: readonly MeterGain[],
  ): Promise<readonly DayGain[]> {
    const days: DayGain[] = [];
    for (const payer of groupByPayer(gains)) {
      const meterIds = await this.addToPayer(tx, payer);
      for (const { scope, day, settled } of payer.gains) {
        const meterId = meterIds.get(buildScopeKey(scope));
        if (meterId === undefined) {
          throw new Error('a meter that gains money was not found');
        }
        days.push({ meterId, day, settled });
      }
    }
    return days;
  }

  /** Adds to the meters of one payer in one mode; returns their ids by scope key. */
  private async addToPayer(
    tx: Tx,
    { accountId, mode, gains }: PayerGains,
  ): Promise<ReadonlyMap<string, string>> {
    const values = sql.join(
      gains.map(
        ({ scope, settled }) =>
          sql`(${buildScopeKey(scope)}::text, ${settled}::bigint)`,
      ),
      sql`, `,
    );
    // Serializes the writers of one meter, and through it of its days. In the order of the scopes,
    // so that two transactions never wait for each other (USG-321).
    const { rows } = await tx.execute<{
      readonly id: string;
      readonly scope_key: string;
    }>(sql`
      WITH
        gain AS (
          SELECT
            day_gain.scope_key,
            sum(day_gain.settled)::bigint AS settled
          FROM
            (
              VALUES
                ${values}
            ) AS day_gain (scope_key, settled)
          GROUP BY
            day_gain.scope_key
        ),
        locked_meter AS (
          SELECT
            usage_meter.id,
            gain.settled
          FROM
            usage_meter
            INNER JOIN gain ON gain.scope_key = usage_meter.scope_key
          WHERE
            usage_meter.mode = ${mode}
            AND ${this.matchPayer(accountId)}
            -- The only part that is written, whatever others exist (USG-328).
            AND usage_meter.part = 0
          ORDER BY
            usage_meter.scope_key
          FOR NO KEY UPDATE OF
            usage_meter
        )
      UPDATE usage_meter AS meter
      SET
        settled_microusd = meter.settled_microusd + locked_meter.settled
      FROM
        locked_meter
      WHERE
        meter.id = locked_meter.id
      RETURNING
        meter.id::text AS id,
        meter.scope_key
    `);
    return new Map(rows.map(({ id, scope_key }) => [scope_key, id]));
  }

  private matchPayer(accountId: string | null): SQL {
    return accountId === null
      ? sql`usage_meter.account_id IS NULL`
      : sql`usage_meter.account_id = ${accountId}`;
  }

  /** Adds what each meter gained to its days, creating a day at zero first. The meters are locked. */
  private async addToDays(tx: Tx, gains: readonly DayGain[]): Promise<void> {
    const emptyDays = sql.join(
      gains.map(({ meterId, day }) => sql`(${meterId}::uuid, ${day}::date, 0)`),
      sql`, `,
    );
    await tx.execute(sql`
      INSERT INTO
        usage_meter_day (meter_id, "day", settled_microusd)
      VALUES
        ${emptyDays}
      ON CONFLICT DO NOTHING
    `);
    const values = sql.join(
      gains.map(
        ({ meterId, day, settled }) =>
          sql`(${meterId}::uuid, ${day}::date, ${settled}::bigint)`,
      ),
      sql`, `,
    );
    await tx.execute(sql`
      UPDATE usage_meter_day AS meter_day
      SET
        settled_microusd = meter_day.settled_microusd + gain.settled
      FROM
        (
          VALUES
            ${values}
        ) AS gain (meter_id, "day", settled)
      WHERE
        meter_day.meter_id = gain.meter_id
        AND meter_day."day" = gain."day"
    `);
  }

  /**
   * The elapsed windows recorded for each operation whose limit's scope is one of the route's five
   * scopes receive what was settled, and no other window does (USG-108). Only an account has one
   * (USG-91), so the payer's row already serializes its writers.
   */
  private async addToWindows(
    tx: Tx,
    movements: readonly Movement[],
  ): Promise<void> {
    const values = sql.join(
      movements.map(
        ({ op, route, settled }) =>
          sql`(${op.id}::uuid, ${route.source}::text, ${route.provider}::text, ${route.item}::text, ${settled}::bigint)`,
      ),
      sql`, `,
    );
    await tx.execute(sql`
      WITH
        gain AS (
          SELECT
            joined_window.limit_id,
            joined_window.starts_at,
            sum(movement.settled)::bigint AS settled
          FROM
            (
              VALUES
                ${values}
            ) AS movement (operation_id, source, provider, item, settled)
            INNER JOIN usage_operation_window AS joined_window ON joined_window.operation_id = movement.operation_id
            INNER JOIN usage_limit AS counted_limit ON counted_limit.id = joined_window.limit_id
          WHERE
            (
              counted_limit.source IS NULL
              OR counted_limit.source = movement.source
            )
            AND (
              counted_limit.provider IS NULL
              OR counted_limit.provider = movement.provider
            )
            AND (
              counted_limit.item IS NULL
              OR counted_limit.item = movement.item
            )
          GROUP BY
            joined_window.limit_id,
            joined_window.starts_at
        )
      UPDATE usage_limit_window AS limit_window
      SET
        settled_microusd = limit_window.settled_microusd + gain.settled
      FROM
        gain
      WHERE
        limit_window.limit_id = gain.limit_id
        AND limit_window.starts_at = gain.starts_at
    `);
  }
}
