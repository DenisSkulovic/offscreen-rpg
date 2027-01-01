// What the release before does to the meters, which this one replaced (USG-300): its statements as
// they stand there, held and settled money moved together. It goes with the column `held_microusd`.
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type { Client } from 'pg';

import { MeterMovementRepository } from '../../src/allowance/meters/meter-movement.repository.js';
import type { MovingOperation } from '../../src/allowance/meters/meter-movement.repository.js';
import {
  buildScopeKey,
  listScopes,
} from '../../src/allowance/meters/meter.rules.js';
import type { Route, Scope } from '../../src/allowance/meters/meter.rules.js';
import type { Mode } from '../../src/input/input-value.schema.js';

/** What one allocation moved: the release before worked it out from its position before and after. */
interface Movement {
  readonly op: MovingOperation;
  readonly route: Route;
  readonly settled: bigint;
  readonly held: bigint;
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

async function moveAsBefore(tx: Tx, movement: Movement): Promise<void> {
  const { op, route, settled, held } = movement;
  if (settled === 0n && held === 0n) {
    return;
  }
  const deltas = listScopes(route).flatMap((scope) => [
    { accountId: null, scope, settled, held },
    { accountId: op.accountId, scope, settled, held },
  ]);
  await insertMissingMeters(tx, op.mode, deltas);
  const moved = await addToMeters(tx, op.mode, deltas);
  await addToDays(tx, op.openedDay, moved);
  if (settled !== 0n) {
    await addToWindows(tx, movement, settled);
  }
}

/**
 * Creates the meters that do not exist yet at zero. A CHECK applies to a proposed row before ON
 * CONFLICT does, so a negative delta cannot ride an upsert.
 */
async function insertMissingMeters(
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
async function addToMeters(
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
        AND ${matchPayer(accountId)}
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

function matchPayer(accountId: string | null): SQL {
  return accountId === null
    ? sql`meter.account_id IS NULL`
    : sql`meter.account_id = ${accountId}`;
}

/** Adds what each meter settled to its day, creating the day at zero first. */
async function addToDays(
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
async function addToWindows(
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

/**
 * The meters as the release before moves them when it settles or corrects a call of an open
 * operation: what settles leaves what was held, and what a correction takes back returns to it.
 */
export class MeterMovementBefore extends MeterMovementRepository {
  override async moveMeters(
    tx: Tx,
    movement: Pick<Movement, 'op' | 'route' | 'settled'>,
  ): Promise<void> {
    await moveAsBefore(tx, { ...movement, held: -movement.settled });
  }
}

/** Holds `held` for a scripted operation, as an opening of the release before (negative: a closing). */
export async function moveHeldAsBefore(
  db: Db,
  {
    operationId,
    accountId,
    route,
    held,
  }: {
    readonly operationId: string;
    readonly accountId: string;
    readonly route: Route;
    readonly held: bigint;
  },
): Promise<void> {
  // No day is written, because nothing settles.
  const op = {
    id: operationId,
    mode: 'scripted' as const,
    accountId,
    openedDay: '',
  };
  await db.transaction((tx) =>
    moveAsBefore(tx, { op, route, settled: 0n, held }),
  );
}

/** The held and settled money of the account's scripted meter over everything. */
export async function readMeterAsBefore(
  admin: Client,
  accountId: string,
): Promise<{ readonly settled: string; readonly held: string } | undefined> {
  const { rows } = await admin.query<{ settled: string; held: string }>(
    `
      SELECT
        settled_microusd::text AS settled,
        held_microusd::text AS held
      FROM
        usage_meter
      WHERE
        mode = 'scripted'
        AND account_id = $1
        AND source IS NULL
        AND provider IS NULL
        AND item IS NULL
    `,
    [accountId],
  );
  return rows[0];
}
