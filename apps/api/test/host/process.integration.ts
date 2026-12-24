// The built API as a process: what its entry reports and how it exits.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';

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
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(typeof address === 'object' && address !== null);
  server.close();
  await once(server, 'close');
  return address.port;
}

test('API-3 API-58 the ordinary entry has no admin routes whatever the environment says, and stops on a signal', async () => {
  const port = String(await freePort());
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
        API_PORT: port,
        NODE_ENV: 'production',
        ADMIN_DATABASE_URL: adminUrl,
        OTEL_SDK_DISABLED: 'true',
      },
      stdio: 'ignore',
    },
  );
  try {
    let response: Response | undefined;
    for (let attempt = 0; attempt < 100 && !response; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      response = await fetch(`http://127.0.0.1:${port}/api/admin/me`).catch(
        () => undefined,
      );
    }
    assert.equal(response?.status, 404);
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    assert.deepEqual(await exited, [0, null]);
  } finally {
    child.kill('SIGKILL');
  }
});
