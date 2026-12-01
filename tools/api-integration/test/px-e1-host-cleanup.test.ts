import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanupOwnedDatabase,
  type PxAdminClient,
  type PxClosures,
} from './helpers/px-e1-host.js';

const runId = '11111111-1111-1111-1111-111111111111';
const databaseName = `offscreen_chamber_run_${'a'.repeat(32)}`;
const ok: PxClosures = { admin: true, app: true, database: true, child: true };

function fake(opts: { count?: unknown; dropFails?: boolean } = {}) {
  const calls: Array<{ sql: string; params?: unknown[] | undefined }> = [];
  let closed = 0;
  let opened = 0;
  const client: PxAdminClient = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT count(*)')) {
        return { rows: [{ count: opts.count ?? '0' }] };
      }
      if (sql.startsWith('DROP DATABASE') && opts.dropFails) {
        throw new Error('database is being accessed');
      }
      return { rows: [] };
    },
    async close() {
      closed += 1;
    },
  };
  return {
    calls,
    openAdmin: async () => {
      opened += 1;
      return client;
    },
    get closed() {
      return closed;
    },
    get opened() {
      return opened;
    },
  };
}
const drops = (f: ReturnType<typeof fake>) =>
  f.calls.filter((c) => c.sql.startsWith('DROP'));
const noTerminate = (f: ReturnType<typeof fake>) =>
  assert.ok(
    f.calls.every((c) => !/terminate|FORCE/i.test(c.sql)),
    'never terminates or forces',
  );

test('remaining connection retains database without DROP', async () => {
  const f = fake({ count: '2' });
  await assert.rejects(
    cleanupOwnedDatabase({
      settleMs: 0,
      runId,
      databaseName,
      created: true,
      closures: ok,
      openAdmin: f.openAdmin,
    }),
    new RegExp(`RETAINED.*${runId}`),
  );
  assert.equal(drops(f).length, 0);
  assert.equal(f.closed, 1);
  assert.deepEqual(f.calls[0]?.params, [databaseName]);
  noTerminate(f);
});

test('zero connections and confirmed closures issue one ordinary DROP', async () => {
  const f = fake();
  await cleanupOwnedDatabase({
      settleMs: 0,
    runId,
    databaseName,
    created: true,
    closures: ok,
    openAdmin: f.openAdmin,
  });
  assert.deepEqual(
    drops(f).map((c) => c.sql),
    [`DROP DATABASE ${databaseName}`],
  );
  assert.equal(f.closed, 1);
  noTerminate(f);
});

test('DROP rejection retains with diagnostic and runId', async () => {
  const f = fake({ dropFails: true });
  await assert.rejects(
    cleanupOwnedDatabase({
      settleMs: 0,
      runId,
      databaseName,
      created: true,
      closures: ok,
      openAdmin: f.openAdmin,
    }),
    (e: unknown) => {
      assert.ok(e instanceof AggregateError);
      assert.match(e.message, new RegExp(`RETAINED.*${runId}`));
      assert.match(String(e.errors[0]), /being accessed/);
      return true;
    },
  );
  assert.equal(drops(f).length, 1);
  assert.equal(f.closed, 1);
  noTerminate(f);
});

test('uncertain closure retains without connecting or DROP', async () => {
  for (const key of ['admin', 'app', 'database', 'child'] as const) {
    const f = fake();
    await assert.rejects(
      cleanupOwnedDatabase({
      settleMs: 0,
        runId,
        databaseName,
        created: true,
        closures: { ...ok, [key]: false },
        openAdmin: f.openAdmin,
      }),
      new RegExp(`RETAINED.*${runId}.*${key}=false`),
    );
    assert.equal(f.opened, 0);
    assert.equal(f.calls.length, 0);
  }
});

test('admin connect failure retains', async () => {
  await assert.rejects(
    cleanupOwnedDatabase({
      settleMs: 0,
      runId,
      databaseName,
      created: true,
      closures: ok,
      openAdmin: async () => {
        throw new Error('connect refused');
      },
    }),
    (e: unknown) =>
      e instanceof AggregateError &&
      new RegExp(`RETAINED.*${runId}`).test(e.message),
  );
});

test('invalid identity is never dropped; uncreated is a no-op', async () => {
  const f = fake();
  await assert.rejects(
    cleanupOwnedDatabase({
      settleMs: 0,
      runId,
      databaseName: 'postgres; DROP',
      created: true,
      closures: ok,
      openAdmin: f.openAdmin,
    }),
    /RETAINED/,
  );
  await cleanupOwnedDatabase({
      settleMs: 0,
    runId,
    databaseName,
    created: false,
    closures: ok,
    openAdmin: f.openAdmin,
  });
  assert.equal(f.opened, 0);
});
