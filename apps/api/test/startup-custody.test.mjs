import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startApi } from '../dist/src/bootstrap/bootstrap.js';

function harness(overrides = {}) {
  const events = [];
  const reports = [];
  const mk = (name, impl) => ({
    close: () => {
      events.push(`${name}.close`);
      return impl ? impl() : Promise.resolve();
    },
  });
  const app = mk('app', overrides.appClose);
  const database = mk('database', overrides.dbClose);
  const options = {
    database,
    checkConnection: async () => {
      events.push('checkConnection');
      if (overrides.checkConnection) return overrides.checkConnection();
    },
    createApplication: async () => {
      events.push('createApplication');
      if (overrides.createApplication) return overrides.createApplication(app);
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
  return { events, reports, options, app };
}

test('success returns the exact app and closes nothing', async () => {
  const h = harness();
  assert.equal(await startApi(h.options), h.app);
  assert.deepEqual(h.events, [
    'checkConnection',
    'createApplication',
    'listen',
  ]);
});

test('connection failure closes only the database', async () => {
  const boom = new Error('connection');
  const h = harness({
    checkConnection: () => Promise.reject(boom),
  });
  await assert.rejects(startApi(h.options), (e) => e === boom);
  assert.deepEqual(h.events, ['checkConnection', 'database.close']);
});

test('application construction failure closes only the database', async () => {
  const boom = new Error('app');
  const h = harness({
    createApplication: () => Promise.reject(boom),
  });
  await assert.rejects(startApi(h.options), (e) => e === boom);
  assert.deepEqual(h.events, [
    'checkConnection',
    'createApplication',
    'database.close',
  ]);
});

test('listen failure closes app then database', async () => {
  const boom = new Error('listen');
  const h = harness({ listen: () => Promise.reject(boom) });
  await assert.rejects(startApi(h.options), (e) => e === boom);
  assert.deepEqual(h.events, [
    'checkConnection',
    'createApplication',
    'listen',
    'app.close',
    'database.close',
  ]);
});

for (const mode of ['reject', 'throw']) {
  test(`app and database close ${mode} with throwing sink: all attempted, original preserved`, async () => {
    const fail = (tag) => () => {
      const err = new Error(tag);
      if (mode === 'throw') throw err;
      return Promise.reject(err);
    };
    const h = harness({
      listen: () => Promise.reject(undefined),
      appClose: fail('app'),
      dbClose: fail('db'),
      sinkThrows: true,
    });
    await assert.rejects(startApi(h.options), (e) => e === undefined);
    assert.deepEqual(h.events.slice(3), ['app.close', 'database.close']);
    assert.deepEqual(
      h.reports.map((r) => r[0]),
      ['app', 'database'],
    );
  });
}
