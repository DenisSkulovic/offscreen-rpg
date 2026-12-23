import assert from 'node:assert/strict';
import { test } from 'node:test';
import { metrics } from '@opentelemetry/api';
import { database, recording } from '../pool-metrics-support.mjs';
import { withPoolMetrics } from '@offscreen/observability/pool-metrics';
// The factory is wiring, so it has no spec beside it: what it connects is proven through the built
// package. A real, never connected pg Pool: no server is needed. Behaviour with connections is in
// test/integration/pool-metrics.integration.mjs.
const unused = {
  totalCount: 0,
  idleCount: 0,
  waitingCount: 0,
  options: {},
};
const broken = () => {
  throw new Error('telemetry fault');
};
test('OBS-20 close stops reading the pool, then closes it as the original close does', async () => {
  const collect = recording();
  const original = database({
    max: 5,
  });
  let reads = 0;
  Object.defineProperty(original.db.$client, 'totalCount', {
    get: () => ((reads += 1), 0),
  });
  const runtime = withPoolMetrics(original, 'runtime');
  assert.equal(runtime.db, original.db);
  await collect();
  assert.equal(reads, 1);
  await runtime.close();
  await runtime.close();
  assert.ok(original.db.$client.ended);
  await collect();
  assert.equal(reads, 1, 'the pool is not read after close');
});
test('OBS-20 the pool reporting is stopped before the pool is closed, and close answers as the original does', (t) => {
  recording();
  const meter = metrics.getMeter('probe');
  const removal = t.mock.method(meter, 'removeBatchObservableCallback');
  t.mock.method(metrics, 'getMeter', () => meter);
  const closed = Promise.resolve();
  let removedAtClose;
  const observed = withPoolMetrics(
    {
      db: {
        $client: unused,
      },
      close: () => {
        removedAtClose = removal.mock.callCount();
        return closed;
      },
    },
    'runtime',
  );
  assert.equal(observed.close(), closed);
  assert.equal(removedAtClose, 1);
});
test('OBS-21 with telemetry off, a telemetry fault or an unreadable pool, the database works as without pool metrics', async () => {
  const faulty = {
    getMeter: broken,
  };
  for (const provider of [undefined, faulty]) {
    metrics.disable();
    if (provider) {
      metrics.setGlobalMeterProvider(provider);
    }
    let closed = 0;
    const observed = withPoolMetrics(
      {
        ...database({
          max: 5,
        }),
        close: () => Promise.resolve(void (closed += 1)),
      },
      'runtime',
    );
    await observed.close();
    assert.equal(closed, 1);
  }
  const collect = recording();
  const unreadable = withPoolMetrics(
    {
      db: {
        get $client() {
          return {
            ...unused,
            get totalCount() {
              return broken();
            },
          };
        },
      },
      close: () => Promise.resolve(),
    },
    'runtime',
  );
  assert.deepEqual((await collect()).points, {});
  await unreadable.close();
});
test('OBS-21 a fault while stopping the pool metrics does not stop the pool from closing', async (t) => {
  recording();
  const meter = metrics.getMeter('probe');
  t.mock.method(meter, 'removeBatchObservableCallback', broken);
  t.mock.method(metrics, 'getMeter', () => meter);
  let closed = 0;
  const observed = withPoolMetrics(
    {
      ...database({
        max: 5,
      }),
      close: () => Promise.resolve(void (closed += 1)),
    },
    'runtime',
  );
  await observed.close();
  assert.equal(closed, 1);
});
