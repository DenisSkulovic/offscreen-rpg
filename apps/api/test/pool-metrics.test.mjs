// The API's two pools as composed: real pg Pools that never connect, so no server is needed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { metrics } from '@opentelemetry/api';
import {
  AggregationTemporality,
  MeterProvider,
  MetricReader,
} from '@opentelemetry/sdk-metrics';
import { expectedAllowanceRights } from '@offscreen/admin';
import { createDatabase } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { openLocalAdmin } from '../dist/src/bootstrap/local-admin.js';
import { run } from '../dist/src/server.js';

const { process, URL } = globalThis;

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

const checkout = realpathSync(mkdtempSync(join(tmpdir(), 'pool-metrics-')));
after(() => rmSync(checkout, { recursive: true, force: true }));
const GRANT_FILE = 'infra/development/admin-allowance-grants.sql';
mkdirSync(join(checkout, 'infra/development'), { recursive: true });
copyFileSync(
  fileURLToPath(new URL(`../../../${GRANT_FILE}`, import.meta.url)),
  join(checkout, GRANT_FILE),
);
const project = `offscreen-${createHash('sha256').update(checkout).digest('hex').slice(0, 16)}`;
const adminUrl = `postgresql://game_admin_allowance:${'a'.repeat(43)}@127.0.0.1:5432/game`;
const profilePath = join(checkout, '.env.admin');
writeFileSync(
  profilePath,
  [
    `ADMIN_PROJECT=${project}`,
    'ADMIN_USER_ID=user-1',
    'ADMIN_DESIGNATION_ID=11111111-1111-4111-8111-111111111111',
    'ADMIN_EXPIRES_AT=2999-01-01T00:00:00.000Z',
    `ADMIN_DATABASE_URL=${adminUrl}`,
    '',
  ].join('\n'),
);
chmodSync(profilePath, 0o600);

/** The real startup check, over a real pool whose login check is answered here. */
const openAdmin = (rights) =>
  openLocalAdmin(
    ['--environment', project, '--profile', profilePath],
    {
      env: {
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://game_runtime:x@127.0.0.1:5432/game',
        ADMIN_DATABASE_URL: adminUrl,
      },
      runtimeDb: scriptedDatabase(() => []).db,
      cookiePrefix: project,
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
      checkout,
      openDatabase: (config, onError) => {
        const database = createDatabase(config, onError);
        database.db.execute = async () => ({
          rows: rights.map((line) => ({ line })),
        });
        return database;
      },
    },
  );
const RIGHTS = expectedAllowanceRights(
  readFileSync(join(checkout, GRANT_FILE), 'utf8'),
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

test('API-53 the runtime pool is reported from startup and no longer after a failed start', async () => {
  const collect = recording();
  const taken = createServer();
  await new Promise((resolve) => taken.listen(0, '127.0.0.1', resolve));
  const saved = { ...process.env };
  Object.assign(process.env, {
    API_HOST: '127.0.0.1',
    API_PORT: String(taken.address().port),
    DATABASE_URL: 'postgresql://game_runtime:x@127.0.0.1:1/game',
    DB_POOL_MAX: '7',
    APP_ORIGIN: 'http://localhost:3000',
    BETTER_AUTH_SECRET: 'pool-metrics-only-placeholder-secret-123',
    GITHUB_CLIENT_ID: 'test',
    GITHUB_CLIENT_SECRET: 'test',
  });
  let whileStarting;
  try {
    // No Admin entry: this is the ordinary startup, stopped by the taken port.
    await run(
      'silent',
      async () => {
        void 0;
      },
      async () => {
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
    );
    assert.equal(process.exitCode, 1);
    assert.deepEqual(limits(whileStarting), [['runtime', 7]]);
    assert.deepEqual(await collect(), [], 'closed with the failed startup');
  } finally {
    process.env = saved;
    process.exitCode = 0;
    taken.close();
  }
});
