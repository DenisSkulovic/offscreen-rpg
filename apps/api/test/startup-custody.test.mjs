import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../dist/src/app.js';
import { startApiWithCustody } from '../dist/src/bootstrap/startup-custody.js';

function harness(overrides = {}) {
  const events = [];
  const reports = [];
  const mk = (name, impl) => ({
    close: () => {
      events.push(`${name}.close`);
      return impl ? impl() : Promise.resolve();
    },
  });
  const cache = mk('cache', overrides.cacheClose);
  const app = mk('app', overrides.appClose);
  const database = mk('database', overrides.dbClose);
  const options = {
    database,
    createCache: async () => {
      events.push('createCache');
      if (overrides.createCache) return overrides.createCache(cache);
      return cache;
    },
    createApp: async (c, closeCache) => {
      events.push('createApp');
      if (overrides.createApp) return overrides.createApp(c, closeCache, app);
      return app;
    },
    listen: async () => {
      events.push('listen');
      if (overrides.listen) return overrides.listen();
    },
    reportCleanup: (resource, error) => {
      reports.push([resource, error]);
      if (overrides.sinkThrows) throw new Error('sink');
    },
  };
  return { events, reports, options, app, cache };
}

test('success returns the exact app and closes nothing', async () => {
  const h = harness();
  assert.equal(await startApiWithCustody(h.options), h.app);
  assert.deepEqual(h.events, ['createCache', 'createApp', 'listen']);
});

test('cache creation rejection closes only the database', async () => {
  const boom = new Error('cache');
  const h = harness({ createCache: () => Promise.reject(boom) });
  await assert.rejects(startApiWithCustody(h.options), (e) => e === boom);
  assert.deepEqual(h.events, ['createCache', 'database.close']);
});

test('app construction rejection closes cache then database', async () => {
  const boom = new Error('app');
  const h = harness({ createApp: () => Promise.reject(boom) });
  await assert.rejects(startApiWithCustody(h.options), (e) => e === boom);
  assert.deepEqual(h.events, [
    'createCache',
    'createApp',
    'cache.close',
    'database.close',
  ]);
});

test('listen rejection closes app, cache, database in order', async () => {
  const boom = new Error('listen');
  const h = harness({ listen: () => Promise.reject(boom) });
  await assert.rejects(startApiWithCustody(h.options), (e) => e === boom);
  assert.deepEqual(h.events, [
    'createCache',
    'createApp',
    'listen',
    'app.close',
    'cache.close',
    'database.close',
  ]);
});

test('app that invoked the shared cache close does not cause a second cache close', async () => {
  const boom = new Error('listen');
  let calls = 0;
  const h = harness({
    createApp: (_c, closeCache, app) => ({
      close: async () => {
        h.events.push('app.close');
        await closeCache();
      },
    }),
    listen: () => Promise.reject(boom),
  });
  const origClose = h.cache.close;
  h.cache.close = () => {
    calls += 1;
    return origClose();
  };
  await assert.rejects(startApiWithCustody(h.options), (e) => e === boom);
  assert.equal(calls, 1);
  assert.deepEqual(h.events, [
    'createCache',
    'createApp',
    'listen',
    'app.close',
    'cache.close',
    'database.close',
  ]);
});

for (const mode of ['reject', 'throw']) {
  test(`app, cache and database close ${mode} with throwing sink: all attempted, original preserved`, async () => {
    const fail = (tag) => () => {
      const err = new Error(tag);
      if (mode === 'throw') throw err;
      return Promise.reject(err);
    };
    const h = harness({
      listen: () => Promise.reject(undefined),
      appClose: fail('app'),
      cacheClose: fail('cache'),
      dbClose: fail('db'),
      sinkThrows: true,
    });
    await assert.rejects(
      startApiWithCustody(h.options),
      (e) => e === undefined,
    );
    assert.deepEqual(h.events.slice(3), [
      'app.close',
      'cache.close',
      'database.close',
    ]);
    assert.deepEqual(
      h.reports.map((r) => r[0]),
      ['app', 'cache', 'database'],
    );
  });
}

function untouched(name) {
  return new Proxy(
    {},
    {
      get() {
        throw new Error(`${name} must not be touched`);
      },
    },
  );
}
