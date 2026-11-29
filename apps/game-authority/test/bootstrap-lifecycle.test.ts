import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { startAuthorityWithCustody } from '../src/bootstrap/lifecycle';

function harness(opts: {
  start?: () => Promise<{ close(): Promise<void> }>;
  serverClose?: () => Promise<void>;
  dbClose?: () => Promise<void>;
}) {
  const events: string[] = [];
  const reports: Array<[string, unknown]> = [];
  const database = {
    close: async () => {
      events.push('db');
      await opts.dbClose?.();
    },
  };
  const server = {
    close: async () => {
      events.push('server');
      await opts.serverClose?.();
    },
  };
  return {
    events,
    reports,
    run: () =>
      startAuthorityWithCustody({
        database,
        start: opts.start ?? (async () => server),
        reportCleanup: (r, e) => {
          reports.push([r, e]);
        },
      }),
  };
}

test('failed start closes database and preserves primary when close rejects', async () => {
  const primary = new Error('primary');
  const h = harness({
    start: async () => {
      throw primary;
    },
    dbClose: async () => {
      throw new Error('db');
    },
  });
  await assert.rejects(h.run(), (e) => e === primary);
  assert.deepEqual(h.events, ['db']);
  assert.deepEqual(
    h.reports.map((r) => r[0]),
    ['database'],
  );
});

test('synchronous start throw closes database and undefined rejection is preserved', async () => {
  const sync = new Error('sync');
  const a = harness({
    start: () => {
      throw sync;
    },
  });
  await assert.rejects(a.run(), (e) => e === sync);
  assert.deepEqual(a.events, ['db']);
  const b = harness({ start: () => Promise.reject(undefined) });
  await assert.rejects(b.run(), (e) => e === undefined);
  assert.deepEqual(b.events, ['db']);
});

test('stop closes server then database and repeated stops share one promise', async () => {
  const h = harness({});
  const { stop } = await h.run();
  const p = stop();
  assert.equal(stop(), p);
  await p;
  await stop();
  assert.deepEqual(h.events, ['server', 'db']);
});

test('database is not closed before a deferred server close settles', async () => {
  let release!: () => void;
  const h = harness({
    serverClose: () => new Promise<void>((r) => (release = r)),
  });
  const { stop } = await h.run();
  const p = stop();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(h.events, ['server']);
  release();
  await p;
  assert.deepEqual(h.events, ['server', 'db']);
});

test('server rejection still attempts database close, first failure preserved, secondary reported', async () => {
  const first = new Error('server');
  const h = harness({
    serverClose: async () => {
      throw first;
    },
    dbClose: async () => {
      throw new Error('db');
    },
  });
  const { stop } = await h.run();
  await assert.rejects(stop(), (e) => e === first);
  assert.deepEqual(h.events, ['server', 'db']);
  assert.deepEqual(
    h.reports.map((r) => r[0]),
    ['server', 'database'],
  );
});

test('database close alone rejecting is surfaced', async () => {
  const dbErr = new Error('db');
  const h = harness({
    dbClose: async () => {
      throw dbErr;
    },
  });
  const { stop } = await h.run();
  await assert.rejects(stop(), (e) => e === dbErr);
  assert.deepEqual(h.reports, []);
});

test('undefined server rejection is distinguished from success', async () => {
  const h = harness({ serverClose: () => Promise.reject(undefined) });
  const { stop } = await h.run();
  await assert.rejects(stop(), (e) => e === undefined);
  assert.deepEqual(h.events, ['server', 'db']);
});

test('a throwing reporter does not replace the primary failure', async () => {
  const primary = new Error('primary');
  await assert.rejects(
    startAuthorityWithCustody({
      database: {
        close: async () => {
          throw new Error('db');
        },
      },
      start: async () => {
        throw primary;
      },
      reportCleanup: () => {
        throw new Error('report');
      },
    }),
    (e) => e === primary,
  );
});

test('main signal handlers share one caught stop and stay installed until settlement', () => {
  const src = readFileSync(
    join(__dirname, '../../src/bootstrap/main.ts'),
    'utf8',
  );
  assert.match(src, /process\.on\('SIGINT', onSignal\)/);
  assert.match(src, /process\.on\('SIGTERM', onSignal\)/);
  assert.doesNotMatch(src, /process\.once\('SIG/);
  assert.equal(
    src.match(
      /\.catch\(\(error\) => \{\s*log\(\s*'error',\s*'game-authority\.shutdown_failed'/g,
    )?.length,
    1,
  );
  const handler = src.slice(
    src.indexOf('const onSignal'),
    src.indexOf('try {\n    process.on'),
  );
  assert.ok(
    handler.indexOf('.catch(') < handler.indexOf("process.off('SIGINT'"),
  );
  assert.ok(
    handler.indexOf('.finally(') < handler.indexOf("process.off('SIGINT'"),
  );
});
