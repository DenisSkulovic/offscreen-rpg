// The process's life over stand-ins for what it opens. The application and its database pool
// are the real ones; the listener is answered here, so no port is taken and nothing connects.
import assert from 'node:assert/strict';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Server as HttpsServer } from 'node:https';
import { Server, Socket } from 'node:net';
import { test, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { NestApplicationContext } from '@nestjs/core';
import { createAdminServices } from '@offscreen/admin';
import type * as Billing from '@offscreen/billing';
import type { RedisClient } from '@offscreen/cache';
import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createLogger } from '@offscreen/observability';
import type { Express } from 'express';
import { recordPoolLimits } from '../../test/fixtures/host-pool-metrics.js';
import { unconnectedRedis } from '../../test/fixtures/host-redis.js';
import { STORY_ENV } from '../../test/fixtures/host-story-env.js';
import { mockTimeouts } from '../../test/fixtures/mocked-time.js';
import { stub } from '../../test/fixtures/stub.js';
import type {
  HostTlsClient,
  HostTlsOptions,
} from '../config/host-tls.client.js';
import type { LocalAdmin } from '../modules/admin/admin.module.js';
import {
  ApiHostService,
  DRAIN_DEADLINE_MS,
  type LocalParts,
} from './api-host.service.js';
import type { ProcessEndClient } from './process-end.client.js';
import type { ProcessRedisClient } from './redis.client.js';
import type { StoryRuntimeService } from './story-runtime/story-runtime.service.js';

/** The real dispatcher connects to its broker, so the case sees what it was asked for. */
const dispatchers = vi.hoisted(() => {
  const opened: string[] = [];
  return { opened, closes: () => opened.push('closed') };
});
vi.mock('@offscreen/billing', async (importOriginal) => ({
  ...(await importOriginal<typeof Billing>()),
  createBillingEventDispatcher: ({ url }: { url: string }) => {
    dispatchers.opened.push(url);
    return {
      dispatchEvent: () => Promise.resolve(),
      close: () => Promise.resolve(void dispatchers.closes()),
    };
  },
}));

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

type LogRecord = Readonly<{
  msg: string;
  port?: number;
  settings?: unknown;
  failed?: unknown;
  code?: unknown;
}>;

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
  /** The code of a listener that fails; by default that of a taken port. */
  code?: string | undefined;
  /** What a close that must not stop the others does. */
  closing?: 'rejects' | undefined;
  adminClose?: (() => Promise<void>) | undefined;
  tls?: HostTlsOptions | undefined;
  flush?: (() => Promise<void>) | undefined;
}>;

/** The listener answers at once, or as a taken port reports it. */
function listener(events: string[], fails: boolean, code = 'EADDRINUSE') {
  const servers: Server[] = [];
  vi.spyOn(Server.prototype, 'listen').mockImplementation(function listen(
    this: Server,
    ...args: unknown[]
  ) {
    servers.push(this);
    events.push(`listen ${String(args[0])} ${String(args[1])}`);
    queueMicrotask(() => {
      const done = args.at(-1);
      if (fails) {
        this.emit('error', Object.assign(new Error('SECRET-CANARY'), { code }));
      } else {
        assert.ok(typeof done === 'function');
        Reflect.apply(done, this, []);
      }
    });
    return this;
  });
  // Nest reports listening only for a server that has an address.
  vi.spyOn(Server.prototype, 'address').mockImplementation(() => ({
    address: '127.0.0.1',
    family: 'IPv4',
    port: 3001,
  }));
  return servers;
}

/** One startup over recorded stand-ins; `events` holds what was opened and closed, in order. */
async function start(scenario: Scenario = {}) {
  const { env = ENV, fault, closing } = scenario;
  const events: string[] = [];
  const records: LogRecord[] = [];
  const seen: { db?: Db; stop?: () => Promise<void> } = {};
  const limits = recordPoolLimits();
  const pools: unknown[][][] = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    {
      write: (line: string) => {
        const record = logRecord(line);
        records.push(record);
        if (record.msg === 'api listening') {
          events.push('listening reported');
        }
        if (record.msg === 'api stopped') {
          events.push('stop reported');
        }
      },
    },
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
      return fault === 'tls' ? broken() : scenario.tls;
    },
  });
  const storyRuntime = stub<Pick<StoryRuntimeService, 'open'>>({
    open: async (_env, given, db) => {
      events.push(given === redis ? 'story' : 'story without redis');
      seen.db = db;
      pools.push(await limits());
      if (fault === 'story') {
        throw new Error('SECRET-CANARY');
      }
      return { close: close('story') };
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
  vi.spyOn(operations, 'stopAdmission').mockImplementation(() => {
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
    serveDescription: () => void events.push('description served'),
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
  const servers = listener(events, fault === 'listen', scenario.code);
  await host.start(env, local);
  const exitCode = process.exitCode ?? 0;
  process.exitCode = 0;
  pools.push(await limits());
  return {
    events,
    records,
    seen,
    host,
    pools,
    exitCode,
    limits,
    redis,
    server: servers[0],
  };
}

const messages = (records: readonly { msg: string }[]) =>
  records.map(({ msg }) => msg);

const OPENING = [
  'fatal errors watched',
  'redis undefined',
  'tls read',
  'story',
  'admin',
  // API-82: while routes can still be added.
  'description served',
  'listen 3001 127.0.0.1',
];

test('API-5 API-57 API-59 a startup opens in one order, listens where configured and watches the stop signals before it reports that it listens', async () => {
  const started = await start();
  assert.deepEqual(started.events, [
    ...OPENING,
    'stop signals watched',
    'listening reported',
  ]);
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

test('API-58 API-133 a stop signal drains, closes what was opened, records the stop, flushes telemetry last and exits zero', async () => {
  const started = await start();
  started.events.length = 0;
  await started.seen.stop?.();
  const { events } = started;
  assert.equal(events[0], 'admin admission stopped');
  assert.deepEqual(events.slice(1, -3).sort(), [
    'admin closed',
    'story closed',
  ]);
  // Last, so that what closing the connections reports is exported too.
  assert.deepEqual(events.slice(-3), [
    'stop reported',
    'telemetry flushed',
    'exit 0',
  ]);
  assert.deepEqual(await started.limits(), []);
});

test('API-60 API-65 API-133 a shutdown still running at the deadline is forced: logged, flushed and exits nonzero', async () => {
  for (const flushFails of [false, true]) {
    let flushes = 0;
    const started = await start({
      adminClose: () => new Promise(() => undefined),
      flush: () => {
        flushes += 1;
        return flushFails ? refused() : Promise.resolve();
      },
    });
    mockTimeouts();
    const stopped = started.seen.stop?.();
    await new Promise((resolve) => setImmediate(resolve));
    vi.advanceTimersByTime(DRAIN_DEADLINE_MS);
    await stopped;
    vi.useRealTimers();
    assert.deepEqual(messages(started.records), [
      'api listening',
      'api shutdown forced',
      'api stopped',
    ]);
    assert.equal(flushes, 1);
    assert.equal(started.events.at(-1), 'exit 1');
  }
});

test('API-60 API-133 a close that rejects is a forced shutdown too', async () => {
  const started = await start();
  vi.spyOn(NestApplicationContext.prototype, 'close').mockImplementation(
    refused,
  );
  await started.seen.stop?.();
  assert.deepEqual(messages(started.records), [
    'api listening',
    'api shutdown forced',
    'api stopped',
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

test('API-59 a start that fails at any step closes what was opened, flushes and exits nonzero', async () => {
  for (const [step, scenario, closed] of FAILURES) {
    const failed = await start(scenario);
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
    // API-133: a failed start is no stop on purpose.
    assert.ok(!failed.events.includes('stop reported'), step);
    assert.deepEqual(
      messages(failed.records).filter((msg) => msg === 'api startup failed'),
      ['api startup failed'],
      step,
    );
    assert.ok(!JSON.stringify(failed.records).includes('SECRET-CANARY'), step);
    assert.equal(failed.exitCode, 1, step);
    // API-53: closed with the failed startup.
    assert.deepEqual(failed.pools.at(-1), [], step);
  }
});

test('API-59 a close that fails does not stop the others', async () => {
  const failed = await start({ fault: 'admin', closing: 'rejects' });
  assert.deepEqual(failed.events.slice(-3), [
    'story closed',
    'redis closed',
    'telemetry flushed',
  ]);
  const listening = await start({ fault: 'listen', closing: 'rejects' });
  assert.equal(listening.events.at(-1), 'telemetry flushed');
  assert.equal(listening.exitCode, 1);
});

/** The Express application the listening server hands its requests to. */
function served(server: Server | undefined) {
  const app = server?.listeners('request').find(isExpress);
  assert.ok(app);
  return app;
}

const isExpress = (listener: unknown): listener is Express =>
  typeof listener === 'function' && 'set' in listener;

/** One request given to the application without a socket; its answered status. */
async function answer(app: Express, url: string): Promise<number> {
  const request = new IncomingMessage(new Socket());
  Object.assign(request, { method: 'GET', url, headers: {} });
  const response = new ServerResponse(request);
  app(request, response);
  for (let pass = 0; pass < 20 && !response.writableEnded; pass += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.ok(response.writableEnded);
  response.emit('close');
  return response.statusCode;
}

test('API-9 API-29 API-72 API-75 API-83 the application is given the TLS pair, the trusted hops, the billing settings, the logger and the Redis client', async () => {
  const started = await start({
    env: {
      ...ENV,
      API_TRUSTED_PROXY_HOPS: '2',
      STRIPE_SECRET_KEY: 'sk_test_abc',
      STRIPE_WEBHOOK_SECRET: 'whsec_abc',
      STRIPE_MEMBERSHIP_PRICE_ID: 'price_abc',
      RABBITMQ_URL: 'amqp://api:secret@broker/billing',
    },
    // No certificate is needed for the server to be the TLS one.
    tls: {},
  });
  assert.ok(started.server instanceof HttpsServer);
  const app = served(started.server);
  assert.equal(app.get('trust proxy'), 2);
  // Signed out, a billing route refuses the session; unregistered, it would not be found.
  assert.equal(await answer(app, '/api/billing'), 401);
  assert.equal(
    messages(started.records).filter((msg) => msg.startsWith('request '))
      .length,
    1,
  );
  // The client was never connected: the application's shutdown sees it as open here.
  vi.spyOn(started.redis, 'isOpen', 'get').mockImplementation(() => true);
  vi.spyOn(started.redis, 'destroy').mockImplementation(() => {
    started.events.push('redis destroyed by the application');
  });
  await started.seen.stop?.();
  assert.ok(started.events.includes('redis destroyed by the application'));
  assert.deepEqual(dispatchers.opened, [
    'amqp://api:secret@broker/billing',
    'closed',
  ]);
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

test('API-65 a drain that ends in time is drained; work still running at the deadline is forced', async () => {
  mockTimeouts();
  assert.equal(
    await unused().shutDownGracefully(closing(() => Promise.resolve())),
    'drained',
  );
  let result: string | undefined;
  const shutdown = unused()
    .shutDownGracefully(closing(() => new Promise(() => undefined)))
    .then((outcome) => void (result = outcome));
  vi.advanceTimersByTime(DRAIN_DEADLINE_MS - 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(result, undefined);
  vi.advanceTimersByTime(1);
  await shutdown;
  assert.equal(result, 'forced');
});

/** What the record of a failed start says beside its fixed text. */
async function causeOf(scenario: Scenario): Promise<Record<string, unknown>> {
  const { records } = await start(scenario);
  const record = records.find(({ msg }) => msg === 'api startup failed');
  assert.ok(record);
  const { settings, failed, code } = record;
  return { settings, failed, code };
}

/** A cause of settings alone. */
const settings = (...names: string[]) => ({
  settings: names,
  failed: undefined,
  code: undefined,
});

test('API-95 API-134 a failed start names a missing address of the broker', async () => {
  const cause = await causeOf({
    env: {
      ...ENV,
      STRIPE_SECRET_KEY: 'sk_test_abc',
      STRIPE_WEBHOOK_SECRET: 'whsec_abc',
      STRIPE_MEMBERSHIP_PRICE_ID: 'price_abc',
    },
  });

  assert.deepEqual(cause, settings('RABBITMQ_URL'));
});

test('API-95 a failed start names the invalid settings of every group, and no value', async () => {
  const cause = await causeOf({
    env: {
      ...ENV,
      LOG_LEVEL: 'SECRET-CANARY',
      API_PORT: 'SECRET-CANARY',
      REDIS_URL: 'SECRET-CANARY',
      BETTER_AUTH_SECRET: undefined,
      DATABASE_URL: undefined,
      STRIPE_SECRET_KEY: 'SECRET-CANARY',
      OFFSCREEN_DOCUMENT_ROOT: 'SECRET-CANARY',
      TEMPORAL_ADDRESS: '127.0.0.1:1',
    },
  });

  const { settings: named } = cause;
  assert.ok(Array.isArray(named));
  assert.deepEqual(named.toSorted(), [
    'API_PORT',
    'BETTER_AUTH_SECRET',
    'DATABASE_URL',
    'LOG_LEVEL',
    'OBJECT_STORAGE_BUCKET',
    'OFFSCREEN_DOCUMENT_ROOT',
    'PAYLOAD_CODEC_KEYS',
    'REDIS_URL',
    'STARTER_CONTENT_DIR',
    'STRIPE_MEMBERSHIP_PRICE_ID',
    'STRIPE_WEBHOOK_SECRET',
    'TEMPORAL_NAMESPACE',
    'TEMPORAL_TASK_QUEUE',
    'WRITER_ROUTES',
  ]);
  assert.equal(cause.failed, undefined);
});

test('API-95 a failed start whose story settings lack Redis names it', async () => {
  assert.deepEqual(
    await causeOf({
      env: {
        ...ENV,
        ...STORY_ENV,
        OFFSCREEN_DEPLOYMENT: 'development-poc',
        REDIS_URL: undefined,
      },
      fault: 'story',
    }),
    settings('REDIS_URL'),
  );
});

test.each<[Fault, string, string | undefined]>([
  ['redis', 'redis client', undefined],
  [
    'tls',
    'host TLS files of DEV_API_TLS_CERT_FILE and DEV_API_TLS_KEY_FILE',
    undefined,
  ],
  ['story', 'story content and connections', undefined],
  ['admin', 'staff access', undefined],
  ['application', 'application', undefined],
  ['listen', 'port', 'EADDRINUSE'],
  ['signals', 'port', undefined],
])(
  'API-95 with valid settings, a start that fails at %s names %s',
  async (fault, failed, code) => {
    assert.deepEqual(await causeOf({ fault }), {
      settings: undefined,
      failed,
      code,
    });
  },
);

test('API-95 an address that cannot be found leaves its code', async () => {
  assert.deepEqual(await causeOf({ fault: 'listen', code: 'ENOTFOUND' }), {
    settings: undefined,
    failed: 'port',
    code: 'ENOTFOUND',
  });
});

test('API-95 a code that is not from the fixed list is left out', async () => {
  const cause = await causeOf({ fault: 'listen', code: 'SECRET-CANARY' });
  assert.equal(cause.code, undefined);
});

test.todo(
  'API-117 of several malformed settings of Stripe or of object storage, the record of a failed start names every one',
);
