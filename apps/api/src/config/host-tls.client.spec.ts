// The refusals decided before a file is read; test/host reads real pairs and serves HTTPS.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HostTlsClient } from './host-tls.client.js';

const CERT = '/private/cert.pem';
const KEY = '/private/key.pem';

test('API-9 without the pair the host serves plain HTTP', () => {
  assert.equal(new HostTlsClient().read({}), undefined);
  assert.equal(new HostTlsClient().read({ NODE_ENV: 'production' }), undefined);
});

test('API-6 API-9 a partial, production or relative pair is refused without echoing its paths', () => {
  const refused: [Record<string, string>, RegExp][] = [
    [{ DEV_API_TLS_CERT_FILE: CERT }, /incomplete pair$/],
    [{ DEV_API_TLS_KEY_FILE: KEY }, /incomplete pair$/],
    [
      {
        NODE_ENV: 'production',
        DEV_API_TLS_CERT_FILE: CERT,
        DEV_API_TLS_KEY_FILE: KEY,
      },
      /not for production$/,
    ],
    [
      { DEV_API_TLS_CERT_FILE: 'cert.pem', DEV_API_TLS_KEY_FILE: 'key.pem' },
      /paths must be absolute$/,
    ],
  ];
  for (const [env, reason] of refused) {
    assert.throws(
      () => new HostTlsClient().read(env),
      (error: Error) =>
        reason.test(error.message) && !error.message.includes('.pem'),
    );
  }
});
