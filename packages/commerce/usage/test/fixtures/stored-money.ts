// The money Usage keeps in its rows, and calls that all wait for Usage's lock.
import type { TestDatabase } from '@offscreen/db/test-database';
import type { Client } from 'pg';

import { must } from './must.js';
import type { Route } from './provisional.js';
import { rows, scopeParts } from './provisional.js';
import { show } from './usage.js';

const USAGE_LOCK = 714_092_631;

interface AllocationMoney {
  readonly cap: string;
  readonly settled: string;
  readonly reserved: string;
}

interface MeterMoney {
  readonly settled: string;
}

export async function allocationOf(
  admin: Client,
  operationId: string,
  route: Route,
): Promise<AllocationMoney> {
  const [row] = await rows<AllocationMoney>(
    admin,
    `
      SELECT
        cap_microusd::text AS cap,
        settled_microusd::text AS settled,
        reserved_microusd::text AS reserved
      FROM
        usage_allocation
      WHERE
        operation_id = $1
        AND source = $2
        AND provider = $3
        AND item = $4
    `,
    [operationId, route.source, route.provider, route.item],
  );
  return must(row, `the allocation for ${show(route)}`);
}

/** The settled money of the scripted meter of one scope, of an account or the platform (null). */
export async function meterOf(
  admin: Client,
  accountId: string | null,
  scope: Partial<Route>,
): Promise<MeterMoney | undefined> {
  const { source, provider, item } = scopeParts(scope);
  const [row] = await rows<MeterMoney>(
    admin,
    `
      SELECT
        sum(settled_microusd)::text AS settled
      FROM
        usage_meter
      WHERE
        mode = 'scripted'
        AND account_id IS NOT DISTINCT FROM $1
        AND source IS NOT DISTINCT FROM $2
        AND provider IS NOT DISTINCT FROM $3
        AND item IS NOT DISTINCT FROM $4
      -- No row, not a null sum, when nothing was spent.
      GROUP BY
        mode
    `,
    [accountId, source, provider, item],
  );
  return row;
}

/** Starts every call while another session holds Usage's lock, so that all of them wait for it. */
export async function raceForLock<T>(
  t: TestDatabase,
  calls: () => Promise<T>[],
): Promise<T[]> {
  await t.admin.query('begin');
  // Usage's own lock: every change of Usage waits behind it.
  await t.admin.query(
    `
      SELECT
        pg_advisory_xact_lock($1)
    `,
    [USAGE_LOCK],
  );
  const started = calls();
  const results = Promise.all(started);
  try {
    await t.waitUntilBlocked(started.length);
  } finally {
    await t.admin.query('commit');
  }
  return await results;
}
