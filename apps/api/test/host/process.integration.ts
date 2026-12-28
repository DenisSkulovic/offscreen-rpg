// The built API as a process: what its entry reports and how it exits.
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { createServer as createHttp2Server } from 'node:http2';
import { createServer, type Server } from 'node:net';
import { setImmediate, setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, test } from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { grpcReceiver } from '@offscreen/observability/testing';
import { scriptedRoute, STORY_ENV } from '../fixtures/host-story-env.js';

const MAIN = fileURLToPath(new URL('../../dist/src/main.js', import.meta.url));

// The unit tests refuse every form of both settings; this proves the process does and exits.
test('API-2 the started release entry refuses an inspection setting before connecting and exits 1', () => {
  // Reports any connection attempt, even one whose error startup would swallow.
  const noConnections = `data:text/javascript,${encodeURIComponent(`
    import net from 'node:net';
    net.Socket.prototype.connect = () => {
      process.stderr.write('SOCKET-CONNECT-SENTINEL');
      throw new Error('SOCKET-CONNECT-SENTINEL');
    };
  `)}`;
  const child = spawnSync(process.execPath, ['--import', noConnections, MAIN], {
    env: {
      OFFSCREEN_DEPLOYMENT: 'development-poc',
      API_PORT: 'not-a-port',
      DATABASE_URL: 'not-a-url',
      DEV_INSPECTORS: 'forged-value',
    },
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(child.signal, null);
  assert.equal(child.status, 1);
  assert.equal(child.stderr, 'API release inspection configuration refused\n');
  assert.equal(child.stdout, '');
});

const adminUrl = `postgresql://game_admin_allowance:${'a'.repeat(43)}@127.0.0.1:5432/game`;
const API_ENV = {
  API_HOST: '127.0.0.1',
  DATABASE_URL: 'postgresql://game_runtime:x@127.0.0.1:5432/game',
  APP_ORIGIN: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'admin-startup-only-placeholder-secret-12',
  GITHUB_CLIENT_ID: 'test',
  GITHUB_CLIENT_SECRET: 'test',
};

/** A port nothing listens on, as a moment ago. */
async function freePort(): Promise<number> {
  const server = createServer();
  const port = await listening(server);
  server.close();
  await once(server, 'close');
  return port;
}

/** Listens on a free loopback port. */
async function listening(server: Server): Promise<number> {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(typeof address === 'object' && address !== null);
  return address.port;
}

type Started = Readonly<{
  url: string;
  child: ChildProcess;
  /** Resolves with the exit code and signal, once all output was read. */
  ended: Promise<unknown[]>;
  output: () => string;
}>;

/** The release entry as a process that has written `reported`: by default, that it listens. */
async function startProcess(
  env: Record<string, string> = {},
  {
    node = [],
    args = [],
    reported = 'api listening',
  }: { node?: string[]; args?: string[]; reported?: string } = {},
): Promise<Started> {
  const port = String(await freePort());
  const child = spawn(process.execPath, [...node, MAIN, ...args], {
    env: { ...API_ENV, API_PORT: port, OTEL_SDK_DISABLED: 'true', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const ended = once(child, 'close');
  let output = '';
  const written = new EventEmitter();
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
      written.emit('more');
    });
  }
  const wrote = async (text: string) => {
    while (!output.includes(text)) {
      const more = await Promise.race([
        once(written, 'more').then(() => true),
        ended.then(() => false),
      ]);
      assert.ok(more, `ended without "${text}": ${output}`);
    }
  };
  await wrote(reported);
  return {
    url: `http://127.0.0.1:${port}`,
    child,
    ended,
    output: () => output,
  };
}

/** One process for the cases of a block; starting it is setup, not part of what a case checks. */
function withProcess(start: () => Promise<Started>): () => Started {
  let started: Started | undefined;
  beforeAll(async () => {
    started = await start();
  });
  afterAll(() => {
    started?.child.kill('SIGKILL');
  });
  return () => {
    assert.ok(started);
    return started;
  };
}

describe('with administration in its environment and arguments', () => {
  const api = withProcess(() =>
    startProcess(
      { NODE_ENV: 'production', ADMIN_DATABASE_URL: adminUrl },
      {
        args: [
          '--environment',
          'offscreen-0123456789abcdef',
          '--profile',
          '/.env.admin',
        ],
      },
    ),
  );

  test('API-3 the ordinary entry has no admin routes whatever the environment says', async () => {
    assert.equal((await fetch(`${api().url}/api/admin/me`)).status, 404);
  });
});

/** A session cookie this API signed, of a session that does not exist. */
const signedCookie = () => {
  const token = 'unknown-session-token';
  const signature = createHmac('sha256', API_ENV.BETTER_AUTH_SECRET)
    .update(token)
    .digest('base64');
  return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
};

describe('with a database', () => {
  let fx: TestDatabase;
  beforeAll(async () => {
    fx = await createTestDatabase();
  });
  afterAll(() => fx.close());
  const api = withProcess(() =>
    startProcess({ DATABASE_URL: fx.urls.runtime }),
  );

  test('API-58 a signal lets a request that waits in the database finish, and then the process exits zero', async () => {
    const { url, child, ended, output } = api();
    const holder = await fx.openClient('owner');
    await holder.query('begin');
    await holder.query('lock table session in access exclusive mode');
    const waiting = fetch(`${url}/api/me`, {
      headers: { cookie: signedCookie() },
    });
    await fx.waitUntilBlocked();
    child.kill('SIGTERM');
    // The listener is gone while the admitted request still waits.
    while (
      await fetch(`${url}/healthz/live`).then(
        () => true,
        () => false,
      )
    ) {
      await setImmediate();
    }
    assert.equal(child.exitCode, null);
    await holder.query('commit');
    assert.equal((await waiting).status, 401);
    assert.deepEqual(await ended, [0, null], output());
  });
});

describe('with telemetry on', () => {
  let fx: TestDatabase;
  let collector: Awaited<ReturnType<typeof grpcReceiver>>;
  beforeAll(async () => {
    fx = await createTestDatabase();
    collector = await grpcReceiver();
  });
  afterAll(async () => {
    await collector.close();
    await fx.close();
  });
  const api = withProcess(() =>
    startProcess({
      DATABASE_URL: fx.urls.runtime,
      OTEL_SDK_DISABLED: 'false',
      OTEL_EXPORTER_OTLP_ENDPOINT: collector.endpoint,
      DEPLOYMENT_ENVIRONMENT: 'development',
    }),
  );

  test('OBS-8 OBS-15 the started API exports its Pino records and measures its pg statements', async () => {
    const { url, child, ended, output } = api();
    // Readiness asks the database (API-55); a stop sends what is queued.
    assert.equal((await fetch(`${url}/healthz/ready`)).status, 200);

    child.kill('SIGTERM');
    assert.deepEqual(await ended, [0, null], output());

    assert.match(collector.bodies('logs'), /api listening/);
    assert.match(
      collector.bodies('metrics'),
      /db\.client\.operation\.duration/,
    );
  });
});

describe.each([
  ['unhandled rejection', 'void Promise.reject(new Error("SECRET-FATAL"))'],
  ['uncaught exception', 'throw new Error("SECRET-FATAL")'],
])('with an %s on a signal', (name, fail) => {
  const onSignal = `process.on('SIGUSR2', () => { ${fail}; });`;
  const api = withProcess(() =>
    startProcess(
      {},
      {
        node: [
          '--import',
          `data:text/javascript,${encodeURIComponent(onSignal)}`,
        ],
      },
    ),
  );

  test(`API-60 an ${name} ends the process nonzero, with one fixed record and nothing of the error`, async () => {
    const { child, ended, output } = api();
    child.kill('SIGUSR2');
    assert.deepEqual(await ended, [1, null]);
    assert.equal(output().split('api fatal error').length, 2, output());
    assert.ok(!output().includes('SECRET-FATAL'), output());
  });
});

/** How a process ended, or that it was still running after a limit inside the drain's 20 s. */
const endedInTime = (ended: Promise<unknown[]>, limitMs = 5000) =>
  Promise.race([ended, setTimeout(limitMs, 'still running', { ref: false })]);

describe('with story settings and a Redis that never answers', () => {
  // A frozen Redis: it accepts the connection and says nothing.
  const silentRedis = createServer((socket) =>
    socket.on('error', () => undefined).resume(),
  );
  // Temporal at the network edge: a client only has to connect, and accepts "unimplemented".
  const temporal = createHttp2Server().on('stream', (stream) => {
    stream.respond(
      {
        ':status': 200,
        'content-type': 'application/grpc',
        'grpc-status': '12',
      },
      { endStream: true },
    );
  });
  let env: Record<string, string> = {};
  beforeAll(async () => {
    env = {
      ...STORY_ENV,
      STARTER_CONTENT_DIR: fileURLToPath(
        new URL('../../../../content/starter', import.meta.url),
      ),
      WRITER_ROUTES: JSON.stringify({ live: scriptedRoute }),
      REDIS_URL: `redis://cache:pw@127.0.0.1:${String(await listening(silentRedis))}`,
      TEMPORAL_ADDRESS: `127.0.0.1:${String(await listening(temporal))}`,
    };
  });
  afterAll(() => {
    silentRedis.close();
    temporal.close();
  });

  test('API-96 a stop ends with the admitted work and exits zero', async () => {
    const { child, ended, output } = await startProcess(env);

    child.kill('SIGTERM');
    const result = await endedInTime(ended);
    child.kill('SIGKILL');

    assert.deepEqual(result, [0, null], output());
  });

  test('API-96 a start that fails still exits', async () => {
    const taken = createServer();
    const port = String(await listening(taken));
    const { child, ended, output } = await startProcess(
      { ...env, API_PORT: port },
      { reported: 'api startup failed' },
    );

    const result = await endedInTime(ended);
    child.kill('SIGKILL');
    taken.close();

    assert.deepEqual(result, [1, null], output());
  });
});

/** The record of API-108, and how often a process wrote it. */
const UNREACHED = 'temporal cannot be reached';
const unreachedRecords = (output: string) => output.split(UNREACHED).length - 1;

// Each case may sit out the look at Temporal (API-108), which is a limit of the product.
describe.each(['gone', 'silent'] as const)(
  'with story settings and a Temporal that is %s',
  { timeout: 30_000 },
  (temporal) => {
    // Accepts a connection and says nothing: Temporal that does not answer, and Redis.
    const silent = createServer((socket) =>
      socket.on('error', () => undefined).resume(),
    );
    let env: Record<string, string> = {};
    beforeAll(async () => {
      const port = await listening(silent);
      env = {
        ...STORY_ENV,
        STARTER_CONTENT_DIR: fileURLToPath(
          new URL('../../../../content/starter', import.meta.url),
        ),
        WRITER_ROUTES: JSON.stringify({ live: scriptedRoute }),
        REDIS_URL: `redis://cache:pw@127.0.0.1:${String(port)}`,
        TEMPORAL_ADDRESS: `127.0.0.1:${String(temporal === 'gone' ? await freePort() : port)}`,
      };
    });
    afterAll(() => {
      silent.close();
    });

    test('API-107 API-108 the API starts, answers and says once that Temporal cannot be reached', async () => {
      const { url, child, output } = await startProcess(env, {
        reported: UNREACHED,
      });

      const alive = await fetch(`${url}/healthz/live`);
      child.kill('SIGKILL');

      assert.equal(alive.status, 200);
      assert.equal(unreachedRecords(output()), 1, output());
    });

    test('API-109 a stop right after the start ends with status zero', async () => {
      const { child, ended, output } = await startProcess(env);

      child.kill('SIGTERM');
      const result = await endedInTime(ended, 15_000);
      child.kill('SIGKILL');

      assert.deepEqual(result, [0, null], output());
      assert.equal(unreachedRecords(output()), 1, output());
    });

    test('API-109 a start that fails still exits nonzero', async () => {
      const taken = createServer();
      const port = String(await listening(taken));
      const { child, ended, output } = await startProcess(
        { ...env, API_PORT: port },
        { reported: 'api startup failed' },
      );

      const result = await endedInTime(ended, 15_000);
      child.kill('SIGKILL');
      taken.close();

      assert.deepEqual(result, [1, null], output());
    });
  },
);
