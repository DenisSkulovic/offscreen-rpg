// WVW-07 group acceptance: grep bounds on a native database (slow page, abort, no lock while
// matching). Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial. Ordering comes
// from pg_locks / pg_stat_activity, not sleeps.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import { createFence } from '../../src/attempts/fence.js';
import {
  bounded,
  effectRows,
  holdTableLock,
  identityOf,
  openWorking,
  runGrep,
  runtimeBackends,
  waitForBlocked,
  waitForMatching,
  withMigrator,
  withSuperuser,
} from '../fixtures/rows.js';

let fx: StoryPlayFixture;
before(async () => {
  fx = await provision();
});
after(async () => {
  await fx?.cleanup();
});

const lockWaiters = (): Promise<number> =>
  withSuperuser(
    fx,
    async (c) =>
      (
        await c.query(
          `select count(*)::int as n from pg_stat_activity
           where datname = current_database() and wait_event_type = 'Lock'`,
        )
      ).rows[0].n,
  );

const settle = <T>(p: Promise<T>) =>
  p.then(
    (value) => ({ value, error: undefined as unknown }),
    (error: unknown) => ({ value: undefined, error }),
  );

async function slowPage(
  how: 'deadline' | 'abort',
): Promise<{ elapsed: number; waitersAfter: number; settled: Awaited<ReturnType<typeof settle<Awaited<ReturnType<typeof runGrep>>>>>; effects: Awaited<ReturnType<typeof effectRows>>; again: Awaited<ReturnType<typeof runGrep>> }> {
  const h = await openWorking(fx, { base: { 'a.md': 'alpha' } });
  const hold = await holdTableLock(fx, 'working_set');
  const controller = new AbortController();
  let settled, elapsed, waitersAfter;
  try {
    const started = performance.now();
    const grep = settle(
      runGrep(h, {
        pattern: 'alpha',
        signal: controller.signal,
        ...(how === 'deadline' && { deadlineMs: 1500 }),
      }),
    );
    await waitForBlocked(fx, 1); // the page statement waits on the lock
    if (how === 'abort') controller.abort();
    settled = await bounded(grep);
    elapsed = performance.now() - started;
    waitersAfter = await lockWaiters();
  } finally {
    await hold.release();
  }
  const effects = await effectRows(fx, h.attemptId);
  const again = await runGrep(h, { pattern: 'alpha' });
  return { elapsed, waitersAfter, settled, effects, again };
}

test('slow page cancel mechanics: the remaining-deadline statement_timeout ends the waiting statement (1.5 s, not the 5 s default)', async () => {
  const r = await slowPage('deadline');
  assert.ok(r.elapsed >= 1000 && r.elapsed < 4000, `elapsed ${r.elapsed}`);
  assert.equal(r.waitersAfter, 0, 'the page query is no longer waiting');
  // Negative control: the same grep with the table free finds the document.
  assert.equal(r.again.incomplete, null);
  assert.deepEqual(r.again.matches.map((m) => m.path), ['a.md']);
});

test('slow page contract: the cancelled page returns incomplete "deadline" and an ok effect row', async () => {
  const r = await slowPage('deadline');
  assert.equal(r.settled.error, undefined, `rejected with ${String(r.settled.error)}`);
  assert.equal(r.settled.value?.incomplete, 'deadline');
  assert.equal(r.effects.at(-1)?.status, 'ok');
});

test('abort cancel mechanics: abort ends the in-flight page query long before the deadline, and no cancel reaches a later statement', async () => {
  const r = await slowPage('abort');
  assert.ok(r.elapsed < 3500, `elapsed ${r.elapsed}`);
  assert.equal(r.waitersAfter, 0);
  assert.equal(r.again.incomplete, null, 'a later operation on the pool is not hit by a stray cancel');
  assert.equal(r.again.matches.length, 1);
});

test('abort contract: the aborted page returns incomplete "aborted"', async () => {
  const r = await slowPage('abort');
  assert.equal(r.settled.error, undefined, `rejected with ${String(r.settled.error)}`);
  assert.equal(r.settled.value?.incomplete, 'aborted');
});

test('no row lock is held while the worker matches: a write fence acquires the attempt meanwhile', async () => {
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('cat.md', `${'a'.repeat(300)}c`);
  const grep = runGrep(h, { pattern: 'a*a*a*a*a*b', deadlineMs: 3000 });
  const probe = await waitForMatching(fx);
  assert.equal(probe.has_xmin, true, 'one snapshot is held across statements (REPEATABLE READ)');
  await withSuperuser(fx, async (c) => {
    const { rows } = await c.query(
      `select locktype, mode, granted from pg_locks where pid = $1`,
      [probe.pid],
    );
    assert.ok(rows.length > 0);
    for (const r of rows)
      assert.ok(
        ['relation', 'virtualxid'].includes(r.locktype) &&
          (r.locktype === 'virtualxid' || r.mode === 'AccessShareLock'),
        `no row, tuple or xid lock while matching: ${r.locktype}/${r.mode}`,
      );
  });
  // The write fence (member FOR SHARE, attempt FOR NO KEY UPDATE) and a member write are not blocked.
  const grant = await bounded(
    fx.runtime.transaction(async (tx) => {
      await tx.execute(sql`select set_config('lock_timeout', '1000', true)`);
      return createFence(identityOf(h))(tx);
    }),
  );
  assert.equal(grant.attemptId, h.attemptId);
  await withMigrator(fx, async (c) => {
    await c.query(`set lock_timeout = '1000ms'`);
    await c.query(
      `update story_member set can_read = can_read where story_id = $1 and user_id = $2`,
      [h.storyId, h.owner.userId],
    );
  });
  const out = await bounded(grep);
  assert.equal(out.incomplete, 'deadline', 'the catastrophic pattern was bounded by the worker deadline');
  assert.equal(
    (await runtimeBackends(fx, `state = 'idle in transaction'`)).length,
    0,
  );
});

test('an effect transaction waiting for the fence sees the backend release: a held write fence conflicts with a second one', async () => {
  // Discriminating control for the fence probe above: a held write fence does block another fence.
  const h = await openWorking(fx);
  const holder = new Client({ connectionString: fx.migratorUrl });
  await holder.connect();
  try {
    await holder.query('begin');
    await holder.query(
      'select 1 from story_play_attempt where id = $1 for no key update',
      [h.attemptId],
    );
    await assert.rejects(
      fx.runtime.transaction(async (tx) => {
        await tx.execute(sql`select set_config('lock_timeout', '300', true)`);
        return createFence(identityOf(h))(tx);
      }),
      (e: { code?: string; cause?: { code?: string } }) =>
        (e.code ?? e.cause?.code) === '55P03',
    );
  } finally {
    await holder.query('rollback');
    await holder.end();
  }
});
