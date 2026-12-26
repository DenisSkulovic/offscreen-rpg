import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { Mode } from '../../input/input-value.schema.js';
import { buildScopeKey, listScopes } from './meter.rules.js';
import type { Position, Route, Scope } from './meter.rules.js';

/** The operation facts a movement is attributed by. */
export interface MovingOperation {
  readonly id: string;
  readonly mode: Mode;
  readonly accountId: string;
  readonly openedDay: string;
}

/** One allocation's change of position within an operation. */
interface Movement {
  readonly op: MovingOperation;
  readonly route: Route;
  readonly before: Position | undefined;
  readonly after: Position;
}

interface MeterDelta {
  readonly accountId: string | null;
  readonly scope: Scope;
  readonly settled: bigint;
  readonly held: bigint;
}

/** A meter just changed, and what its settled money moved by. */
interface MovedMeter {
  readonly id: string;
  readonly settled: bigint;
}

/**
 * The one place meters, meter days and elapsed windows change (USG-38). Every transition of an
 * allocation (open, reserve, release, settle, correct, close) states the allocation's position
 * before and after, and `moveMeters` applies the difference to the ten meters its route touches,
 * in the same transaction (USG-242).
 */
export class MeterMovementRepository {
  /** Moves the meters by the difference between an allocation's two positions. */
  async moveMeters(tx: Tx, movement: Movement): Promise<void> {
    const { op, route, before, after } = movement;
    const held = after.held - (before?.held ?? 0n);
    const settled = after.settled - (before?.settled ?? 0n);
    if (settled === 0n && held === 0n) {
      return;
    }
    const deltas = listScopes(route).flatMap((scope) => [
      { accountId: null, scope, settled, held },
      { accountId: op.accountId, scope, settled, held },
    ]);
    await this.insertMissingMeters(tx, op.mode, deltas);
    const moved = await this.addToMeters(tx, op.mode, deltas);
    await this.addToDays(tx, op.openedDay, moved);
    if (settled !== 0n) {
      await this.addToWindows(tx, movement, settled);
    }
  }

  /**
   * Creates the meters that do not exist yet at zero. A CHECK applies to a proposed row before ON
   * CONFLICT does, so a negative delta cannot ride an upsert.
   */
  private async insertMissingMeters(
    tx: Tx,
    mode: Mode,
    deltas: readonly MeterDelta[],
  ): Promise<void> {
    const meters = sql.join(
      deltas.map(
        ({ accountId, scope }) =>
          sql`(${randomUUID()}::uuid, ${mode}, ${accountId}::uuid, ${scope.source}, ${scope.provider}, ${scope.item}, 0, 0)`,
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
          settled_microusd,
          held_microusd
        )
      VALUES
        ${meters}
      ON CONFLICT DO NOTHING
    `);
  }

  /** Adds each delta to its meter and returns every meter it changed. */
  private async addToMeters(
    tx: Tx,
    mode: Mode,
    deltas: readonly MeterDelta[],
  ): Promise<readonly MovedMeter[]> {
    const moved: MovedMeter[] = [];
    for (const accountId of new Set(deltas.map((delta) => delta.accountId))) {
      const values = sql.join(
        deltas
          .filter((delta) => delta.accountId === accountId)
          .map(
            ({ scope, settled, held }) =>
              sql`(${buildScopeKey(scope)}::text, ${settled}::bigint, ${held}::bigint)`,
          ),
        sql`, `,
      );
      const { rows } = await tx.execute<{
        readonly id: string;
        readonly settled: string;
      }>(sql`
        UPDATE usage_meter AS meter
        SET
          settled_microusd = meter.settled_microusd + delta.settled,
          held_microusd = meter.held_microusd + delta.held
        FROM
          (
            VALUES
              ${values}
          ) AS delta (scope_key, settled, held)
        WHERE
          meter.mode = ${mode}
          AND ${this.matchPayer(accountId)}
          AND meter.scope_key = delta.scope_key
        RETURNING
          meter.id::text AS id,
          delta.settled::text AS settled
      `);
      for (const { id, settled } of rows) {
        moved.push({ id, settled: BigInt(settled) });
      }
    }
    return moved;
  }

  private matchPayer(accountId: string | null): SQL {
    return accountId === null
      ? sql`meter.account_id IS NULL`
      : sql`meter.account_id = ${accountId}`;
  }

  /** Adds what each meter settled to its day, creating the day at zero first. */
  private async addToDays(
    tx: Tx,
    day: string,
    meters: readonly MovedMeter[],
  ): Promise<void> {
    const changed = meters.filter(({ settled }) => settled !== 0n);
    if (changed.length === 0) {
      return;
    }
    const emptyDays = sql.join(
      changed.map(({ id }) => sql`(${id}::uuid, ${day}::date, 0)`),
      sql`, `,
    );
    await tx.execute(sql`
      INSERT INTO
        usage_meter_day (meter_id, "day", settled_microusd)
      VALUES
        ${emptyDays}
      ON CONFLICT DO NOTHING
    `);
    const deltas = sql.join(
      changed.map(({ id, settled }) => sql`(${id}::uuid, ${settled}::bigint)`),
      sql`, `,
    );
    await tx.execute(sql`
      UPDATE usage_meter_day AS meter_day
      SET
        settled_microusd = meter_day.settled_microusd + delta.settled
      FROM
        (
          VALUES
            ${deltas}
        ) AS delta (meter_id, settled)
      WHERE
        meter_day.meter_id = delta.meter_id
        AND meter_day."day" = ${day}::date
    `);
  }

  /**
   * The elapsed windows recorded for the operation whose limit's scope is one of the route's
   * five scopes receive the account's settled delta, and no other window does (USG-108).
   */
  private async addToWindows(
    tx: Tx,
    { op, route }: Pick<Movement, 'op' | 'route'>,
    settled: bigint,
  ): Promise<void> {
    await tx.execute(sql`
      UPDATE usage_limit_window AS limit_window
      SET
        settled_microusd = limit_window.settled_microusd + ${settled}::bigint
      FROM
        usage_operation_window AS joined_window
        INNER JOIN usage_limit AS counted_limit ON counted_limit.id = joined_window.limit_id
      WHERE
        joined_window.operation_id = ${op.id}
        AND limit_window.limit_id = joined_window.limit_id
        AND limit_window.starts_at = joined_window.starts_at
        AND (
          counted_limit.source IS NULL
          OR counted_limit.source = ${route.source}
        )
        AND (
          counted_limit.provider IS NULL
          OR counted_limit.provider = ${route.provider}
        )
        AND (
          counted_limit.item IS NULL
          OR counted_limit.item = ${route.item}
        )
    `);
  }
}
