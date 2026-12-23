// The API's two pools as composed: real pg Pools that never connect, so no server is needed.
import assert from 'node:assert/strict';
import { Server } from 'node:net';
import { test } from 'node:test';
import { metrics } from '@opentelemetry/api';
import {
  AggregationTemporality,
  MeterProvider,
  MetricReader,
} from '@opentelemetry/sdk-metrics';
import { createDatabase } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { openLocalAdmin } from '../dist/src/host/local-admin/local-admin.service.js';
import { run } from '../dist/src/host/api-host.service.js';
import { stubbedCheckout } from './fixtures/local-checkout.mjs';

const { process } = globalThis;

/** Delta, so that a pool no longer read has no point at all. */
class CollectingReader extends MetricReader {
  constructor() {
    super({
      aggregationTemporalitySelector: () => AggregationTemporality.DELTA,
    });
  }
  async onForceFlush() {
    void 0;
  }
  async onShutdown() {
    void 0;
  }
}

function recording() {
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  return async () => {
    const { resourceMetrics } = await reader.collect();
    return resourceMetrics.scopeMetrics
      .filter(({ scope }) => scope.name === 'offscreen.db.pool')
      .flatMap(({ metrics: list }) => list)
      .flatMap(({ descriptor, dataPoints }) =>
        dataPoints.map(({ attributes, value }) => ({
          name: descriptor.name,
          pool: attributes['db.client.connection.pool.name'],
          value,
        })),
      );
  };
}
const limits = (points) =>
  points
    .filter(({ name }) => name === 'db.client.connection.limit')
    .map(({ pool, value }) => [pool, value]);

const { ARGV, ENV, PROJECT, RIGHTS, files } = stubbedCheckout();

/** The real startup check, over a real pool whose login check is answered here. */
const openAdmin = (rights) =>
  openLocalAdmin(
    ARGV,
    {
      env: ENV,
      runtimeDb: scriptedDatabase([{ statement: 'audit AS (' }]).db,
      cookiePrefix: PROJECT,
      logger: {
        error: () => {
          void 0;
        },
        warn: () => {
          void 0;
        },
      },
    },
    {
      files,
      openDatabase: (config, onError) => {
        const database = createDatabase(config, onError);
        database.db.execute = async () => ({
          rows: rights.map((line) => ({ line })),
        });
        return database;
      },
    },
  );

test('API-53 the Admin pool is reported once its login is accepted, until it closes', async () => {
  const collect = recording();
  assert.deepEqual(await collect(), [], 'no Admin, no series');
  await assert.rejects(openAdmin([]));
  assert.deepEqual(await collect(), [], 'a refused login is not a pool');
  const admin = await openAdmin(RIGHTS);
  assert.deepEqual(limits(await collect()), [['admin', 2]]);
  await admin.close();
  assert.deepEqual(await collect(), []);
});

test('API-53 the runtime pool is reported from startup and no longer after a failed start', async (t) => {
  const collect = recording();
  // The port is taken, as the listener reports it.
  t.mock.method(Server.prototype, 'listen', function listen() {
    queueMicrotask(() => this.emit('error', new Error('EADDRINUSE')));
    return this;
  });
  const env = {
    API_HOST: '127.0.0.1',
    API_PORT: '3001',
    DATABASE_URL: 'postgresql://game_runtime:x@127.0.0.1:1/game',
    DB_POOL_MAX: '7',
    APP_ORIGIN: 'http://localhost:3000',
    BETTER_AUTH_SECRET: 'pool-metrics-only-placeholder-secret-123',
    GITHUB_CLIENT_ID: 'test',
    GITHUB_CLIENT_SECRET: 'test',
  };
  let whileStarting;
  try {
    // No Admin entry: this is the ordinary startup, stopped by the taken port.
    await run(
      { env, level: 'silent' },
      async () => {
        void 0;
      },
      {
        openLocalAdmin: async () => {
          whileStarting = await collect();
          return {
            operations: {
              stopAdmission: () => {
                void 0;
              },
              settled: async () => {
                void 0;
              },
            },
            close: async () => {
              void 0;
            },
          };
        },
      },
    );
    assert.equal(process.exitCode, 1);
    assert.deepEqual(limits(whileStarting), [['runtime', 7]]);
    assert.deepEqual(await collect(), [], 'closed with the failed startup');
  } finally {
    process.exitCode = 0;
  }
});
