// The process's life over stand-ins for what it opens. The application and its database pool
// are the real ones; the listener is answered here, so no port is taken and nothing connects.
import assert from 'node:assert/strict';
import { Server } from 'node:net';
import { test, type TestContext } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { NestApplicationContext } from '@nestjs/core';
import { createAdminServices } from '@offscreen/admin';
import type { RedisClient } from '@offscreen/cache';
import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createLogger } from '@offscreen/observability';
import { recordPoolLimits } from '../../test/fixtures/host-pool-metrics.js';
import { unconnectedRedis } from '../../test/fixtures/host-redis.js';
import { stub } from '../../test/fixtures/stub.js';
import type { HostTlsClient } from '../config/host-tls.client.js';
import type { LocalAdmin } from '../modules/admin/admin.module.js';
import {
  ApiHostService,
  DRAIN_DEADLINE_MS,
  type LocalParts,
} from './api-host.service.js';
import type { ProcessEndClient } from './process-end.client.js';
import type { ProcessRedisClient } from './redis.client.js';
import type { StoryRuntimeService } from './story-runtime/story-runtime.service.js';

const ENV: Record<string, string | undefined> = {
  API_HOST: '127.0.0.1',
  API_PORT: '3001',
  DATABASE_URL: 'postgresql://game_runtime:x@127.0.0.1:1/game',
  DB_POOL_MAX: '7',
  APP_ORIGIN: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'api-host-only-placeholder-secret-123456',
  GITHUB_CLIENT_ID: 'test',
  GITHUB_CLIENT_SECRET: 'test',
};

type LogRecord = Readonly<{ msg: string; port?: number }>;

const isLogRecord = (value: unknown): value is LogRecord =>
  typeof value === 'object' && value !== null && 'msg' in value;

function logRecord(line: string): LogRecord {
  const record: unknown = JSON.parse(line);
  assert.ok(isLogRecord(record));
  return record;
}

/** The same from a step that answers later. */
const refused = () => Promise.reject(new Error('SECRET-CANARY'));

/** A step that throws what nothing may log. */
const broken = (): never => {
  throw new Error('SECRET-CANARY');
};

type Fault =
  'redis' | 'tls' | 'story' | 'admin' | 'application' | 'listen' | 'signals';

type Scenario = Readonly<{
  env?: Record<string, string | undefined>;
  fault?: Fault | undefined;
  /** What a close that must not stop the others does. */
  closing?: 'rejects' | undefined;
  adminClose?: (() => Promise<void>) | undefined;
  flush?: (() => Promise<void>) | undefined;
}>;

/** The listener answers at once, or as a taken port reports it. */
function listener(t: TestContext, events: string[], fails: boolean) {
  t.mock.method(
    Server.prototype,
    'listen',
    function listen(this: Server, ...args: unknown[]) {
      events.push(`listen ${String(args[0])} ${String(args[1])}`);
      queueMicrotask(() => {
        const done = args.at(-1);
        if (fails) {
          this.emit('error', new Error('EADDRINUSE'));
        } else {
          assert.ok(typeof done === 'function');
          Reflect.apply(done, this, []);
        }
      });
      return this;
    },
  );
  // Nest reports listening only for a server that has an address.
  t.mock.method(Server.prototype, 'address', () => ({
    address: '127.0.0.1',
    family: 'IPv4',
    port: 3001,
  }));
}

/** One startup over recorded stand-ins; `events` holds what was opened and closed, in order. */
async function start(t: TestContext, scenario: Scenario = {}) {
  const { env = ENV, fault, closing } = scenario;
  const events: string[] = [];
  const records: LogRecord[] = [];
  const seen: { db?: Db; stop?: () => Promise<void> } = {};
  const limits = recordPoolLimits();
  const pools: unknown[][][] = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    { write: (line: string) => records.push(logRecord(line)) },
  );
  const close = (name: string) => () => {
    events.push(`${name} closed`);
    return closing === 'rejects' ? refused() : Promise.resolve();
  };
  const redis = unconnectedRedis();
  const redisClient = stub<ProcessRedisClient>({
    open: (url) => {
      events.push(`redis ${String(url)}`);
      return fault === 'redis' ? broken() : redis;
    },
    close: (given: RedisClient | undefined) => {
      events.push(given === redis ? 'redis closed' : 'no redis to close');
    },
  });
  const hostTls = stub<HostTlsClient>({
    read: () => {
      events.push('tls read');
      return fault === 'tls' ? broken() : undefined;
    },
  });
  const storyRuntime = stub<Pick<StoryRuntimeService, 'open'>>({
    open: async (_env, given, db) => {
      events.push(given === redis ? 'story' : 'story without redis');
      seen.db = db;
      pools.push(await limits());
      return fault === 'story' ? broken() : { close: close('story') };
    },
  });
  // The package's real operations: Nest looks into what it is given as a provider.
  const { db } = scriptedDatabase([]);
  const operations = createAdminServices({
    db,
    usageDb: db,
    environment: 'offscreen-0000000000000000',
    grants: [],
    reportFailure: broken,
  });
  t.mock.method(operations, 'stopAdmission', () => {
    events.push('admin admission stopped');
  });
  const admin: LocalAdmin = {
    operations,
    close: scenario.adminClose ?? close('admin'),
  };
  const local: LocalParts = {
    openLocalAdmin: (host) => {
      events.push(
        host.runtimeDb === seen.db && host.env === env
          ? 'admin'
          : 'admin with other parts',
      );
      return fault === 'admin' ? refused() : Promise.resolve(admin);
    },
    localInspection: () => (fault === 'application' ? broken() : undefined),
  };
  const processEnd = stub<ProcessEndClient>({
    exitOnFatalError: () => void events.push('fatal errors watched'),
    onStopSignal: (stop) => {
      events.push('stop signals watched');
      seen.stop = stop;
      if (fault === 'signals') {
        broken();
      }
    },
    exitAfterOutput: (code) => void events.push(`exit ${String(code)}`),
  });
  const flush =
    scenario.flush ??
    (() => {
      events.push('telemetry flushed');
      return Promise.resolve();
    });
  const host = new ApiHostService(
    logger,
    storyRuntime,
    processEnd,
    redisClient,
    hostTls,
    flush,
  );
  listener(t, events, fault === 'listen');
  await host.start(env, local);
  const exitCode = process.exitCode ?? 0;
  process.exitCode = 0;
  pools.push(await limits());
  return { events, records, seen, host, pools, exitCode, limits };
}

const messages = (records: readonly { msg: string }[]) =>
  records.map(({ msg }) => msg);

const OPENING = [
  'fatal errors watched',
  'redis undefined',
  'tls read',
  'story',
  'admin',
  'listen 3001 127.0.0.1',
];

test('API-5 API-59 a startup opens in one order, listens where configured and then watches the stop signals', async (t) => {
  const started = await start(t);
  assert.deepEqual(started.events, [...OPENING, 'stop signals watched']);
  assert.deepEqual(
    started.records.map(({ msg, port }) => [msg, port]),
    [['api listening', 3001]],
  );
  assert.equal(started.exitCode, 0);
  // API-53: the runtime pool is reported from startup.
  // Read while the story runtime opens, and still read once the startup has ended.
  assert.deepEqual(started.pools[0], [['runtime', 7]]);
  assert.equal(started.pools[1]?.length, 1);
  started.seen.db?.$client.emit('error', new Error('SECRET-CANARY'));
  assert.deepEqual(messages(started.records).slice(1), [
    'database connection error outside a request',
  ]);
  await started.seen.stop?.();
});

test('API-58 a stop signal drains, closes what was opened and exits zero', async (t) => {
  const started = await start(t);
  started.events.length = 0;
  await started.seen.stop?.();
  const { events } = started;
  assert.equal(events[0], 'admin admission stopped');
  assert.ok(
    events.indexOf('admin closed') < events.indexOf('telemetry flushed'),
  );
  assert.equal(events.at(-1), 'exit 0');
  assert.deepEqual([...events].sort(), [
    'admin admission stopped',
    'admin closed',
    'exit 0',
    'story closed',
    'telemetry flushed',
  ]);
  assert.deepEqual(await started.limits(), []);
});

test('API-60 API-65 a shutdown still running at the deadline is forced: logged, flushed and exits nonzero', async (t) => {
  for (const flushFails of [false, true]) {
    let flushes = 0;
    const started = await start(t, {
      adminClose: () => new Promise(() => undefined),
      flush: () => {
        flushes += 1;
        return flushFails ? refused() : Promise.resolve();
      },
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const stopped = started.seen.stop?.();
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(DRAIN_DEADLINE_MS);
    await stopped;
    t.mock.timers.reset();
    assert.deepEqual(messages(started.records), [
      'api listening',
      'api shutdown forced',
    ]);
    assert.equal(flushes, 1);
    assert.equal(started.events.at(-1), 'exit 1');
  }
});

test('API-60 a close that rejects is a forced shutdown too', async (t) => {
  const started = await start(t);
  t.mock.method(NestApplicationContext.prototype, 'close', refused);
  await started.seen.stop?.();
  assert.deepEqual(messages(started.records), [
    'api listening',
    'api shutdown forced',
  ]);
  assert.equal(started.events.at(-1), 'exit 1');
});

/** What each failing step leaves to close, in the order the startup closes it itself. */
const FAILURES: readonly [string, Scenario, readonly string[]][] = [
  ['configuration', { env: { ...ENV, API_PORT: 'SECRET-CANARY' } }, []],
  ['redis', { fault: 'redis' }, []],
  ['TLS pair', { fault: 'tls' }, ['redis']],
  [
    'sign-in settings',
    { env: { ...ENV, BETTER_AUTH_SECRET: undefined } },
    ['redis'],
  ],
  ['database', { env: { ...ENV, DATABASE_URL: undefined } }, ['redis']],
  ['story runtime', { fault: 'story' }, ['redis']],
  ['local admin', { fault: 'admin' }, ['story', 'redis']],
  ['application', { fault: 'application' }, ['admin', 'story', 'redis']],
  // Here the application's own shutdown closes first; the closes after it are idempotent.
  ['listener', { fault: 'listen' }, ['admin', 'story', 'redis']],
  ['stop signals', { fault: 'signals' }, ['admin', 'story', 'redis']],
];

test('API-59 a start that fails at any step closes what was opened, flushes and exits nonzero', async (t) => {
  for (const [step, scenario, closed] of FAILURES) {
    const failed = await start(t, scenario);
    const closes = failed.events.filter((event) => event.endsWith(' closed'));
    const byTheApplication = ['listener', 'stop signals'].includes(step);
    assert.deepEqual(
      byTheApplication ? closes.slice(-closed.length) : closes,
      closed.map((name) => `${name} closed`),
      step,
    );
    if (byTheApplication) {
      const before = closes.slice(0, -closed.length);
      assert.ok(before.includes('admin closed'), step);
      assert.ok(before.includes('story closed'), step);
    }
    assert.equal(failed.events.at(-1), 'telemetry flushed', step);
    assert.deepEqual(
      messages(failed.records).filter((msg) => msg === 'api startup failed'),
      ['api startup failed'],
      step,
    );
    assert.ok(!JSON.stringify(failed.records).includes('SECRET'), step);
    assert.equal(failed.exitCode, 1, step);
    // API-53: closed with the failed startup.
    assert.deepEqual(failed.pools.at(-1), [], step);
  }
});

test('API-59 a close that fails does not stop the others', async (t) => {
  const failed = await start(t, { fault: 'admin', closing: 'rejects' });
  assert.deepEqual(failed.events.slice(-3), [
    'story closed',
    'redis closed',
    'telemetry flushed',
  ]);
  const listening = await start(t, { fault: 'listen', closing: 'rejects' });
  assert.equal(listening.events.at(-1), 'telemetry flushed');
  assert.equal(listening.exitCode, 1);
});

/** An application whose close is the case's to settle. */
const closing = (close: () => Promise<void>) =>
  stub<INestApplication>({ close });

const unused = () =>
  new ApiHostService(
    createLogger({ serviceName: 'game-api', level: 'silent' }),
    stub<Pick<StoryRuntimeService, 'open'>>({}),
    stub<ProcessEndClient>({}),
    stub<ProcessRedisClient>({}),
    stub<HostTlsClient>({}),
    () => Promise.resolve(),
  );

test('API-65 a drain that ends in time is drained; work still running at the deadline is forced', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal(
    await unused().shutDownGracefully(closing(() => Promise.resolve())),
    'drained',
  );
  let result: string | undefined;
  const shutdown = unused()
    .shutDownGracefully(closing(() => new Promise(() => undefined)))
    .then((outcome) => void (result = outcome));
  t.mock.timers.tick(DRAIN_DEADLINE_MS - 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(result, undefined);
  t.mock.timers.tick(1);
  await shutdown;
  assert.equal(result, 'forced');
});
