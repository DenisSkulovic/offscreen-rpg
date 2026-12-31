import assert from 'node:assert/strict';
import { test } from 'vitest';
import { jpeg } from '../../test/fixtures/images.js';
import { answered, lost } from '../../test/fixtures/sent.js';
import {
  readDownloadResponse,
  readTokenResponse,
  trustedMediaUrl,
} from './fal-media.rules.js';

test('PIX-13 only fal.media and its subdomains over plain https are trusted', () => {
  for (const url of [
    'https://fal.media/files/a.png',
    'https://v3.fal.media/files/rabbit/abc.jpg',
    'https://v3.fal.media:443/a.jpg',
  ]) {
    assert.equal(trustedMediaUrl(url)?.href, new URL(url).href, url);
  }
  for (const url of [
    'http://v3.fal.media/files/a.jpg',
    'https://fal.media.evil.example/a.jpg',
    'https://evilfal.media/a.jpg',
    'https://user:pw@v3.fal.media/a.jpg',
    'https://user@v3.fal.media/a.jpg',
    'https://:pw@v3.fal.media/a.jpg',
    'https://v3.fal.media:8443/a.jpg',
    'https://169.254.169.254/latest',
    'file:///etc/passwd',
    'scripted://image/x',
    'not a url',
  ]) {
    assert.equal(trustedMediaUrl(url), undefined, url);
  }
});

test('PIX-47 PIX-52 only a 200 answer with a token of at most 4096 token characters gives a token; else why', () => {
  const token = 'a.b~c+d/e=f-g_1';
  assert.deepEqual(readTokenResponse(answered(200, { token })), { token });
  const longest = 't'.repeat(4096);
  assert.deepEqual(readTokenResponse(answered(200, { token: longest })), {
    token: longest,
  });
  for (const sent of [
    answered(200, { token: `${longest}t` }),
    answered(200, { token: '' }),
    answered(200, { token: 'two words' }),
    answered(200, { token: 7 }),
    answered(200, {}),
    answered(200, 'not json'),
  ]) {
    assert.deepEqual(readTokenResponse(sent), { reason: 'malformed' });
  }
  for (const status of [201, 408, 429, 500]) {
    assert.deepEqual(readTokenResponse(answered(status, { token })), {
      reason: 'http_status',
    });
  }
  for (const status of [400, 401, 403]) {
    assert.deepEqual(readTokenResponse(answered(status, { token })), {
      reason: 'http_status',
      lasting: true,
    });
  }
  assert.deepEqual(readTokenResponse(lost), { reason: 'transport' });
});

test('PIX-21 PIX-43 PIX-45 PIX-47 a missing file is expired; other failures are unavailable; an overflowing body is too large', () => {
  const read = (sent: Parameters<typeof readDownloadResponse>[0]) =>
    readDownloadResponse(sent, { width: 640, height: 480 });
  for (const status of [404, 410]) {
    assert.deepEqual(read(answered(status)), { kind: 'expired' });
  }
  for (const status of [199, 300, 302, 408, 429, 500]) {
    assert.deepEqual(read(answered(status)), {
      kind: 'unavailable',
      reason: 'http_status',
    });
  }
  for (const status of [400, 401, 403]) {
    assert.deepEqual(read(answered(status)), {
      kind: 'unavailable',
      reason: 'http_status',
      lasting: true,
    });
  }
  for (const reason of ['transport', 'deadline', 'aborted'] as const) {
    assert.deepEqual(read({ kind: 'failed', reason }), {
      kind: 'unavailable',
      reason,
    });
  }
  assert.deepEqual(read({ kind: 'failed', reason: 'malformed' }), {
    kind: 'invalid',
    reason: 'too_large',
  });
});

test('PIX-14 a successful download is validated against its declared type and the expected size', () => {
  const sent = (status: number) => ({
    kind: 'response' as const,
    status,
    headers: new Headers({ 'content-type': 'image/jpeg' }),
    bytes: jpeg(640, 480),
  });
  for (const status of [200, 299]) {
    const outcome = readDownloadResponse(sent(status), {
      width: 640,
      height: 480,
    });
    assert.equal(outcome.kind, 'acquired');
  }
  assert.deepEqual(
    readDownloadResponse(sent(200), { width: 640, height: 481 }),
    { kind: 'invalid', reason: 'dimensions' },
  );
});
