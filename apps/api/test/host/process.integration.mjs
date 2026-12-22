// The built API as a process: what its entry reports and how it exits.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const MAIN = fileURLToPath(new URL('../../dist/src/main.js', import.meta.url));

test('API-2 the release entry refuses either inspection setting before connecting', () => {
  // Reports any connection attempt, even one whose error startup would swallow.
  const noConnections = `data:text/javascript,${encodeURIComponent(`
    import net from 'node:net';
    net.Socket.prototype.connect = () => {
      process.stderr.write('SOCKET-CONNECT-SENTINEL');
      throw new Error('SOCKET-CONNECT-SENTINEL');
    };
  `)}`;
  for (const name of ['DEV_INSPECTORS', 'PREVIEW_SUBSCRIBER_REDIS_URL']) {
    for (const value of ['', 'forged-value']) {
      const child = spawnSync(
        process.execPath,
        ['--import', noConnections, MAIN],
        {
          env: {
            OFFSCREEN_DEPLOYMENT: 'development-poc',
            API_PORT: 'not-a-port',
            DATABASE_URL: 'not-a-url',
            [name]: value,
          },
          encoding: 'utf8',
          timeout: 10_000,
        },
      );
      assert.equal(child.signal, null);
      assert.equal(child.status, 1);
      assert.equal(
        child.stderr,
        'API release inspection configuration refused\n',
      );
      assert.equal(child.stdout, '');
    }
  }
});

test('API-59 a failed startup logs one static record and exits nonzero', () => {
  const child = spawnSync(process.execPath, [MAIN], {
    env: { OTEL_SDK_DISABLED: 'true', API_PORT: 'SECRET-CANARY' },
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.equal(child.status, 1);
  const output = child.stdout + child.stderr;
  assert.ok(!output.includes('SECRET-CANARY'));
  const records = child.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(records.length, 1);
  assert.equal(records[0].msg, 'api startup failed');
  assert.deepEqual(Object.keys(records[0]).sort(), [
    'level',
    'msg',
    'service',
    'time',
  ]);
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

async function listenOnFreePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

test('API-3 the ordinary entry has no admin routes whatever the environment says', async () => {
  const free = await listenOnFreePort();
  const { port } = free.address();
  await new Promise((resolve) => free.close(resolve));
  const child = spawn(
    process.execPath,
    [
      MAIN,
      '--environment',
      'offscreen-0123456789abcdef',
      '--profile',
      '/.env.admin',
    ],
    {
      env: {
        ...API_ENV,
        API_PORT: String(port),
        NODE_ENV: 'production',
        ADMIN_DATABASE_URL: adminUrl,
        OTEL_SDK_DISABLED: 'true',
      },
      stdio: 'ignore',
    },
  );
  try {
    let response;
    for (let attempt = 0; attempt < 100 && !response; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      response = await fetch(`http://127.0.0.1:${port}/api/admin/me`).catch(
        () => undefined,
      );
    }
    assert.equal(response?.status, 404);
  } finally {
    child.kill();
  }
});

const FATAL = fileURLToPath(new URL('./fatal-error.mjs', import.meta.url));

test('API-60 an unhandled rejection writes one fixed record and exits nonzero', () => {
  const child = spawnSync(process.execPath, [FATAL], {
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.equal(child.status, 1);
  assert.ok(!(child.stdout + child.stderr).includes('SECRET-CANARY'));
  const records = child.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    records.map((record) => record.msg),
    ['api fatal error'],
  );
});
