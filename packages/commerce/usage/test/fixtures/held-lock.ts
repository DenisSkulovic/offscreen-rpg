// Arranges two changes that meet: one holds its locks while the other runs, and the database says
// whether the other waits for it (USG-301 to USG-315). Nothing here waits for a length of time to
// decide a case.
import { setTimeout as pause } from 'node:timers/promises';
import type { Db, Tx } from '@offscreen/db';
import type { TestDatabase } from '@offscreen/db/test-database';
import { withoutTheOneLock } from './funded.js';
import type { FinanceLock, NamedPayer } from './funded.js';
import { run, show } from './usage.js';

export type Change<T = unknown> = (tx: Tx, fin: FinanceLock) => Promise<T>;

/** Runs a change in a transaction of its own; fails the test unless it commits. */
export type Run = <T>(db: Db, change: Change<T>) => Promise<T>;

/** Runs the changes of `payer` with the one lock switched off, as they will run once it is gone. */
export function forPayer(payer: NamedPayer): Run {
  return async (db, change) => {
    const result = await withoutTheOneLock.financeTransaction(
      db,
      payer,
      change,
    );
    if (result.kind !== 'committed') {
      throw new Error(`the change was not committed: ${show(result)}`);
    }
    return result.value;
  };
}

/** A promise and the call that resolves it. */
function makeSignal(): { promise: Promise<void>; fire: () => void } {
  let fire: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    fire = resolve;
  });
  return { promise, fire };
}

/** Runs `change` and keeps its transaction uncommitted until the returned call, which commits it. */
export async function hold<T>(
  db: Db,
  change: Change<T>,
  runChange: Run = run,
): Promise<() => Promise<T>> {
  const ran = makeSignal();
  const gate = makeSignal();
  const committed = runChange(db, async (tx, fin) => {
    const value = await change(tx, fin);
    ran.fire();
    await gate.promise;
    return value;
  });
  await Promise.race([ran.promise, committed]);
  return () => {
    gate.fire();
    return committed;
  };
}

/** Whether `call` waits for a lock, or ends without waiting. */
export async function waits(
  t: TestDatabase,
  call: Promise<unknown>,
): Promise<boolean> {
  const ended = call.then(
    () => true,
    () => true,
  );
  const observer = await t.openClient('admin');
  try {
    for (let look = 0; look < 500; look += 1) {
      if (await Promise.race([ended, pause(10, false)])) {
        return false;
      }
      const { rows } = await observer.query<{ sessions: number }>(`
        SELECT
          count(*)::int AS sessions
        FROM
          pg_stat_activity
        WHERE
          datname = current_database()
          AND wait_event_type = 'Lock'
      `);
      if ((rows[0]?.sessions ?? 0) > 0) {
        return true;
      }
    }
    throw new Error('the call neither ended nor waited for a lock');
  } finally {
    await observer.end();
  }
}

/** Runs `next` while `first` is uncommitted, and says whether it had to wait for it. */
export async function meetHeld<T>(
  t: TestDatabase,
  first: Change,
  next: () => Promise<T>,
  runFirst: Run = run,
): Promise<{ readonly waited: boolean; readonly result: T }> {
  const commit = await hold(t.db, first, runFirst);
  const second = next();
  let waited: boolean;
  try {
    waited = await waits(t, second);
  } finally {
    await commit();
  }
  return { waited, result: await second };
}

/**
 * Runs both changes so that each has its first locks when the other goes on: the first one stops at
 * its first write to an operation or an attempt, the second one there or at a lock of the first.
 * Each fails the test unless it commits, so a deadlock fails it.
 */
export async function meetHalfway<T>(
  t: TestDatabase,
  first: () => Promise<T>,
  next: () => Promise<T>,
): Promise<readonly [T, T]> {
  const holder = await t.openClient('admin');
  try {
    await holder.query('begin');
    await holder.query(
      'LOCK TABLE usage_operation, usage_attempt IN SHARE MODE',
    );
    const one = first();
    await t.waitUntilBlocked(1);
    const two = next();
    await t.waitUntilBlocked(2);
    await holder.query('rollback');
    return await Promise.all([one, two]);
  } finally {
    await holder.end();
  }
}

/** Holds the rows that `select ... FOR ...` locks in a session of its own while `body` runs. */
export async function holdingRows<T>(
  t: TestDatabase,
  select: string,
  params: readonly unknown[],
  body: () => Promise<T>,
): Promise<T> {
  const holder = await t.openClient('admin');
  try {
    await holder.query('begin');
    await holder.query(select, [...params]);
    return await body();
  } finally {
    await holder.query('rollback');
    await holder.end();
  }
}
