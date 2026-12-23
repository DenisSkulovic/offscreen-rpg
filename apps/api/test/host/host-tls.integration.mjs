import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createAuthnServices } from '@offscreen/authn';
import { createApp } from '../../dist/src/app.js';
import { HostTlsClient } from '../../dist/src/config/host-tls.client.js';
import { tlsPair } from '../fixtures/tls-pair.mjs';

const dir = mkdtempSync(join(tmpdir(), 'api-host-tls-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const pair = (name) => tlsPair(dir, name);

const a = pair('a');
const b = pair('b');
const env = (p) => ({
  DEV_API_TLS_CERT_FILE: p.cert,
  DEV_API_TLS_KEY_FILE: p.key,
});

test('API-9 valid pair is accepted', () => {
  const options = new HostTlsClient().read(env(a));
  assert.ok(options.cert && options.key);
});

test('API-6 API-9 unsafe, missing or mismatched files fail without echoing paths or key material', () => {
  const loose = pair('loose');
  chmodSync(loose.key, 0o644);
  const link = join(dir, 'link-key.pem');
  symlinkSync(a.key, link);
  const junk = join(dir, 'junk.pem');
  writeFileSync(junk, 'secret-junk', { mode: 0o600 });
  const cases = [
    {
      DEV_API_TLS_CERT_FILE: join(dir, 'missing.pem'),
      DEV_API_TLS_KEY_FILE: a.key,
    },
    env(loose),
    { DEV_API_TLS_CERT_FILE: a.cert, DEV_API_TLS_KEY_FILE: link },
    { DEV_API_TLS_CERT_FILE: a.cert, DEV_API_TLS_KEY_FILE: dir },
    { DEV_API_TLS_CERT_FILE: junk, DEV_API_TLS_KEY_FILE: a.key },
    { DEV_API_TLS_CERT_FILE: a.cert, DEV_API_TLS_KEY_FILE: b.key },
  ];
  for (const input of cases) {
    assert.throws(
      () => new HostTlsClient().read(input),
      (error) =>
        !error.message.includes(dir) && !error.message.includes('secret-junk'),
    );
  }
});

test('API-9 a PEM file over the size limit is refused', () => {
  const large = join(dir, 'large-cert.pem');
  // A certificate that would be accepted, padded past 16 KiB.
  writeFileSync(large, readFileSync(a.cert, 'utf8').padEnd(16385, '\n'), {
    mode: 0o600,
  });
  assert.throws(
    () =>
      new HostTlsClient().read({
        DEV_API_TLS_CERT_FILE: large,
        DEV_API_TLS_KEY_FILE: a.key,
      }),
    { message: 'host certificate is too large' },
  );
});

test('API-9 createApp serves native HTTPS on loopback without a database query', async () => {
  const database = {
    close: async () => {
      void 0;
    },
    db: {},
    checkConnection: async () => {
      throw new Error('unexpected database query');
    },
  };
  const origin = 'http://localhost:3000';
  const { auth, sessions } = createAuthnServices(database.db, {
    origin,
    secret: 'host-tls-only-placeholder-secret-123',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  const app = await createApp(database, { auth, sessions }, origin, {
    httpsOptions: new HostTlsClient().read(env(a)),
  });
  try {
    await app.listen(0, '127.0.0.1');
    const url = new URL(await app.getUrl());
    assert.equal(url.protocol, 'https:');
    const status = (ca) =>
      new Promise((resolve, reject) => {
        const req = request(
          { host: '127.0.0.1', port: url.port, path: '/healthz/live', ca },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          },
        );
        req.on('error', reject);
        req.end();
      });
    assert.equal(await status(readFileSync(a.cert)), 200);
    await assert.rejects(status(undefined));
  } finally {
    await app.close();
  }
});
