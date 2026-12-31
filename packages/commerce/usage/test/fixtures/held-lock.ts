// Arranges two changes that meet: one holds its locks while the other runs, and the database says
// whether the other waits for it (USG-301 to USG-315). Nothing here waits for a length of time to
// decide a case.
import { setTimeout as pause } from 'node:timers/promises';
import type { Db, Tx } from '@offscreen/db';
import type { TestDatabase } from '@offscreen/db/test-database';
import type { FinanceLock } from './funded.js';
import { run } from './usage.js';

export type Change<T = unknown> = (tx: Tx, fin: FinanceLock) => Promise<T>;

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
): Promise<() => Promise<T>> {
  const ran = makeSignal();
  const gate = makeSignal();
  const committed = run(db, async (tx, fin) => {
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
): Promise<{ readonly waited: boolean; readonly result: T }> {
  const commit = await hold(t.db, first);
  const second = next();
  let waited: boolean;
  try {
    waited = await waits(t, second);
  } finally {
    await commit();
  }
  return { waited, result: await second };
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
