import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { Mode } from './inputs.js';

/*
 * Moving money: the one place meters, meter days and elapsed windows change (USG-38).
 * Every transition of an allocation (open, reserve, release, settle, close, operator
 * resolution) states the allocation's position before and after, and `moveMeters` applies
 * the difference to the ten meters its route touches, in the same transaction.
 */

/** The calendar of `day`, `week` and `month` windows (USG-5). */
export const PLATFORM_TIME_ZONE = 'Europe/Vilnius';

/** The separator of a scope key; no scope part contains it. */
const SEPARATOR = '\u001f';

export interface Route {
  readonly source: string;
  readonly provider: string;
  readonly item: string;
}

/** A consumption scope: an absent part is wider. */
export interface Scope {
  readonly source: string | null;
  readonly provider: string | null;
  readonly item: string | null;
}

/** The five scopes a route belongs to, widest first (USG-62). */
export const scopesOf = ({ source, provider, item }: Route): Scope[] => [
  { source: null, provider: null, item: null },
  { source, provider: null, item: null },
  { source: null, provider, item: null },
  { source, provider, item: null },
  { source, provider, item },
];

/** The stored `usage_meter.scope_key` of a scope. */
export const scopeKeyOf = (scope: Scope): string =>
  [scope.source ?? '', scope.provider ?? '', scope.item ?? ''].join(SEPARATOR);

/** What an allocation puts into the meters. */
export interface Position {
  /** Reserved plus, while the operation is open, the unreserved remainder. */
  readonly held: bigint;
  readonly settled: bigint;
  /** A failed operation's settled cost is the platform's alone (USG-7). */
  readonly accountSettled: bigint;
}

export interface OperationState {
  readonly closed: boolean;
  readonly outcome: 'delivered' | 'failed' | null;
}

export interface AllocationMoney {
  readonly capMicrousd: bigint;
  readonly settledMicrousd: bigint;
  readonly reservedMicrousd: bigint;
}

export function positionOf(
  op: OperationState,
  allocation: AllocationMoney,
): Position {
  const { capMicrousd, settledMicrousd, reservedMicrousd } = allocation;
  const unreserved = capMicrousd - settledMicrousd - reservedMicrousd;
  return {
    held: op.closed
      ? reservedMicrousd
      : (unreserved > 0n ? unreserved : 0n) + reservedMicrousd,
    settled: settledMicrousd,
    accountSettled: op.outcome === 'failed' ? 0n : settledMicrousd,
  };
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

/** Adds each delta to its meter, creating the meter first, and returns every meter's id. */
async function addToMeters(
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
            sql`(${scopeKeyOf(d.scope)}::text, ${d.settled}::bigint, ${d.held}::bigint)`,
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
    moved.push(...rows.map((r) => ({ id: r.id, settled: BigInt(r.settled) })));
  }
  return moved;
}

async function addToDays(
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
async function addToWindows(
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

/** One allocation's change of position within an operation. */
export interface Movement {
  readonly op: MovingOperation;
  readonly route: Route;
  readonly before: Position | undefined;
  readonly after: Position;
}

/** Moves the meters by the difference between an allocation's two positions. */
export async function moveMeters(
  tx: Tx,
  { op, route, before, after }: Movement,
): Promise<void> {
  const held = after.held - (before?.held ?? 0n);
  const platform = after.settled - (before?.settled ?? 0n);
  const account = after.accountSettled - (before?.accountSettled ?? 0n);
  const deltas = scopesOf(route).flatMap((scope) => [
    { accountId: null, scope, settled: platform, held },
    { accountId: op.accountId, scope, settled: account, held },
  ]);
  const changed = deltas.filter((d) => d.settled !== 0n || d.held !== 0n);
  if (changed.length === 0) {
    return;
  }
  const meters = await addToMeters(tx, op.mode, changed);
  await addToDays(tx, op.openedDay, meters);
  if (account !== 0n) {
    await addToWindows(tx, op.id, route, account);
  }
}
