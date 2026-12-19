import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock, test } from 'node:test';
import { createApp } from '@offscreen/api/app';
import { readConfig } from '@offscreen/api/config';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createAuth } from '@offscreen/authn';

test('API binds a real HTTP listener and closes cleanly', async () => {
  const database = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: 'postgresql://localhost/bootstrap_unused',
    }),
    () => {
      void 0;
    },
  );
  const auth = createAuth(database.db, {
    origin: 'http://localhost:3000',
    secret: 'bootstrap-only-placeholder-secret-1234',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  const app = await createApp(database, auth, 'http://localhost:3000');
  try {
    await app.listen(0, '127.0.0.1');
    const origin = await app.getUrl();
    const response = await fetch(`${origin}/healthz/live`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
    assert.equal((await fetch(`${origin}/api/health/live`)).status, 404);
    assert.equal(
      (
        await fetch(
          `${origin}/api/chamber-tools/stories/00000000-0000-4000-8000-000000000000`,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(
          `${origin}/api/stories/00000000-0000-4000-8000-000000000000/chamber`,
          { method: 'PUT', headers: { origin: 'http://localhost:3000' } },
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(
          `${origin}/api/stories/00000000-0000-4000-8000-000000000000/responses/00000000-0000-4000-8000-000000000001`,
          { method: 'PUT', headers: { origin: 'http://localhost:3000' } },
        )
      ).status,
      404,
    );
    const failure = mock.method(auth.api, 'getSession', () =>
      Promise.reject(new Error('sensitive-query-parameter')),
    );
    try {
      const unavailable = await fetch(`${origin}/api/me`);
      assert.equal(unavailable.status, 500);
      assert.ok(
        !(await unavailable.text()).includes('sensitive-query-parameter'),
      );
    } finally {
      failure.mock.restore();
    }
  } finally {
    await app.close();
  }
});

test('API binds a native HTTPS listener with a synthetic pair', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bootstrap-tls-'));
  const database = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: 'postgresql://localhost/bootstrap_unused',
    }),
    () => {
      void 0;
    },
  );
  const auth = createAuth(database.db, {
    origin: 'http://localhost:3000',
    secret: 'bootstrap-only-placeholder-secret-1234',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=synthetic',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
        '-keyout',
        join(dir, 'key.pem'),
        '-out',
        join(dir, 'cert.pem'),
      ],
      { stdio: 'ignore' },
    );
    const cert = readFileSync(join(dir, 'cert.pem'));
    const app = await createApp(database, auth, 'http://localhost:3000', {
      httpsOptions: { cert, key: readFileSync(join(dir, 'key.pem')) },
    });
    try {
      await app.listen(0, '127.0.0.1');
      const url = new URL(await app.getUrl());
      assert.equal(url.protocol, 'https:');
      const status = await new Promise((resolve, reject) => {
        const req = request(
          {
            host: '127.0.0.1',
            port: url.port,
            path: '/healthz/live',
            ca: cert,
          },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          },
        );
        req.on('error', reject);
        req.end();
      });
      assert.equal(status, 200);
    } finally {
      await app.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('API-5 API-6 configuration rejects invalid ports without echoing supplied values', () => {
  for (const port of ['', '0', '-1', '65536', '3.5', 'secret-value']) {
    assert.throws(() => readConfig({ API_PORT: port }), {
      message: 'Invalid API configuration: API_PORT',
    });
  }
  const { host, port } = readConfig({});
  assert.deepEqual({ host, port }, { host: '127.0.0.1', port: 3001 });
  assert.equal(readConfig({ API_PORT: '4000' }).port, 4000);
});
