import { metrics } from '@opentelemetry/api';
import { expect, test, vi } from 'vitest';

import { withPoolMetrics } from '../../src/pool-metrics/pool-metrics.module.js';
import { database, recording } from '../pool-metrics-support.js';

// The factory is wiring, so it has no spec beside it: what it connects is proven here. A real,
// never connected pg Pool: no server is needed. Behaviour with connections is in
// test/integration/pool-metrics.integration.ts.
const UNUSED = {
  totalCount: 0,
  idleCount: 0,
  waitingCount: 0,
  options: {},
};

function broken(): never {
  throw new Error('telemetry fault');
}

/** A real pool whose `close` counts its calls, wrapped with its metrics. */
function setup() {
  const closes: string[] = [];
  const observed = withPoolMetrics(
    {
      ...database({ max: 5 }),
      close: () => {
        closes.push('closed');
        return Promise.resolve();
      },
    },
    'runtime',
  );
  return { observed, closes };
}

/** A meter whose removal of the report is what `removal` does. */
function spiedMeter(removal?: () => never) {
  recording();
  const meter = metrics.getMeter('probe');
  const spy = vi.spyOn(meter, 'removeBatchObservableCallback');
  if (removal !== undefined) {
    spy.mockImplementation(removal);
  }
  vi.spyOn(metrics, 'getMeter').mockImplementation(() => meter);
  return spy;
}

test('OBS-20 close stops reading the pool, then closes it as the original close does', async () => {
  const collect = recording();
  const original = database({ max: 5 });
  let reads = 0;
  Object.defineProperty(original.db.$client, 'totalCount', {
    get: () => ((reads += 1), 0),
  });
  const runtime = withPoolMetrics(original, 'runtime');
  expect(runtime.db).toBe(original.db);
  await collect();
  expect(reads).toBe(1);

  await runtime.close();
  await runtime.close();

  expect(original.db.$client.ended).toBe(true);
  await collect();
  // The pool is not read after close.
  expect(reads).toBe(1);
});

test.todo('OBS-58 a closed pool is no longer exported');

test('OBS-20 the pool reporting is stopped before the pool is closed, and close answers as the original does', () => {
  const removal = spiedMeter();
  const closed = Promise.resolve();
  let removedAtClose: number | undefined;
  const observed = withPoolMetrics(
    {
      db: { $client: UNUSED },
      close: () => {
        removedAtClose = removal.mock.calls.length;
        return closed;
      },
    },
    'runtime',
  );

  const answer = observed.close();

  expect(answer).toBe(closed);
  expect(removedAtClose).toBe(1);
});

test.each([
  { telemetry: 'off', provider: undefined },
  { telemetry: 'faulty', provider: { getMeter: broken } },
])(
  'OBS-21 with telemetry $telemetry the database closes as without pool metrics',
  async ({ provider }) => {
    metrics.disable();
    const registered = [provider]
      .filter((given) => given !== undefined)
      .map((given) => metrics.setGlobalMeterProvider(given));
    const { observed, closes } = setup();

    await observed.close();

    expect(registered).not.toContain(false);
    expect(closes).toStrictEqual(['closed']);
  },
);

test('OBS-21 an unreadable pool is not reported and closes as without pool metrics', async () => {
  const collect = recording();
  const unreadable = withPoolMetrics(
    {
      db: {
        get $client() {
          return {
            ...UNUSED,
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

  const { points } = await collect();

  expect(points).toStrictEqual({});
  await expect(unreadable.close()).resolves.toBeUndefined();
});

test('OBS-21 a fault while stopping the pool metrics does not stop the pool from closing', async () => {
  spiedMeter(broken);
  const { observed, closes } = setup();

  await observed.close();

  expect(closes).toStrictEqual(['closed']);
});
