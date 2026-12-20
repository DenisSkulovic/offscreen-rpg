import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createImageGenerator } from '../../dist/index.js';
import {
  CREDENTIAL,
  falConfig,
  json,
  stubFetch,
  transportFailure,
} from './stub-fetch.mjs';

// Specification tests of live acquisition and image validation (PIX-13, PIX-14, PIX-21).

const URL_OK = 'https://v3.fal.media/files/rabbit/abc.jpg';
const expected = { width: 640, height: 480 };

/** A minimal JPEG: SOI, an APP0 segment, then SOF0 with the given dimensions. */
function jpeg(width, height) {
  const app0 = [
    0xff,
    0xe0,
    0x00,
    0x10,
    ...Buffer.from('JFIF\0'),
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
  ];
  const sof0 = [
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x03,
    1,
    0x22,
    0,
    2,
    0x11,
    1,
    3,
    0x11,
    1,
  ];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof0, 0xff, 0xd9]);
}

/** A PNG signature and IHDR with the given dimensions. */
function png(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return new Uint8Array(b);
}

function serve(
  bytes,
  { status = 200, type = 'image/jpeg', headers = {} } = {},
) {
  return () =>
    new Response(bytes, {
      status,
      headers: { 'content-type': type, ...headers },
    });
}

const TOKEN_URL = 'https://rest.fal.ai/storage/auth/token';
const token = () => json(200, { token: 'storage-token', expires_at: 'x' });

async function acquire(url, respond, image = {}, tokenRespond = token) {
  const stub = stubFetch([
    { method: 'POST', url: TOKEN_URL, respond: tokenRespond },
    { method: 'GET', url, respond },
  ]);
  const g = createImageGenerator(falConfig(stub.fetch));
  const outcome = await g.acquire(
    { url, contentType: 'image/jpeg', ...image },
    expected,
  );
  return { outcome, stub };
}

test('PIX-14 a valid JPEG is acquired with its bytes, digest, type and dimensions', async () => {
  const bytes = jpeg(640, 480);
  const { outcome, stub } = await acquire(URL_OK, serve(bytes));
  assert.equal(outcome.kind, 'acquired');
  assert.deepEqual(Buffer.from(outcome.bytes), Buffer.from(bytes));
  assert.equal(
    outcome.sha256,
    createHash('sha256').update(bytes).digest('hex'),
  );
  assert.equal(outcome.contentType, 'image/jpeg');
  assert.equal(outcome.width, 640);
  assert.equal(outcome.height, 480);
  assert.equal(stub.calls.length, 2);
});

test('PIX-14 a valid PNG is acquired', async () => {
  const { outcome } = await acquire(
    'https://fal.media/files/a.png',
    serve(png(640, 480), { type: 'image/png' }),
  );
  assert.equal(outcome.kind, 'acquired');
  assert.equal(outcome.contentType, 'image/png');
});

test('PIX-13 the download carries a short-lived storage token, never the key, and follows no redirect', async () => {
  const { outcome, stub } = await acquire(
    URL_OK,
    serve(new Uint8Array(), {
      status: 302,
      headers: { location: 'https://evil.example/x' },
    }),
  );
  assert.equal(outcome.kind, 'unavailable');
  assert.equal(stub.calls.length, 2);
  const [exchange, download] = stub.calls;
  assert.equal(exchange.headers.get('authorization'), `Key ${CREDENTIAL}`);
  assert.equal(download.url, URL_OK);
  assert.equal(download.headers.get('authorization'), 'Bearer storage-token');
});

test('PIX-13 a refused token exchange is unavailable and nothing is downloaded', async () => {
  for (const tokenRespond of [
    () => json(401, { detail: 'no' }),
    () => json(200, { token: '' }),
    transportFailure,
  ]) {
    const { outcome, stub } = await acquire(
      URL_OK,
      serve(new Uint8Array()),
      {},
      tokenRespond,
    );
    assert.equal(outcome.kind, 'unavailable');
    assert.equal(stub.calls.length, 1);
  }
});

test('PIX-13 an untrusted URL is refused and nothing is fetched', async () => {
  for (const url of [
    'http://v3.fal.media/files/a.jpg',
    'https://fal.media.evil.example/a.jpg',
    'https://evilfal.media/a.jpg',
    'https://user:pw@v3.fal.media/a.jpg',
    'https://v3.fal.media:8443/a.jpg',
    'https://169.254.169.254/latest',
    'file:///etc/passwd',
    'scripted://image/x',
  ]) {
    const { outcome, stub } = await acquire(url, serve(jpeg(640, 480)));
    assert.deepEqual(outcome, { kind: 'refused' }, url);
    assert.equal(stub.calls.length, 0, url);
  }
});

test('PIX-14 a wrong type, signature or dimensions is invalid', async () => {
  for (const [respond, reason] of [
    [serve(jpeg(640, 480), { type: 'text/html' }), 'type'],
    [serve(jpeg(640, 480), { type: 'image/gif' }), 'type'],
    [serve(png(640, 480), { type: 'image/jpeg' }), 'signature'],
    [serve(new Uint8Array([1, 2, 3]), { type: 'image/png' }), 'signature'],
    [serve(jpeg(512, 480)), 'dimensions'],
    [serve(png(640, 481), { type: 'image/png' }), 'dimensions'],
    [serve(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), 'dimensions'],
  ]) {
    const { outcome } = await acquire(URL_OK, respond);
    assert.deepEqual(outcome, { kind: 'invalid', reason });
  }
});

test('PIX-14 a body over the image bound is invalid and abandoned', async () => {
  let pulled = 0;
  const chunk = new Uint8Array(1024 * 1024);
  const body = new ReadableStream({
    pull(controller) {
      pulled += 1;
      controller.enqueue(chunk);
      if (pulled > 64) {
        controller.close();
      }
    },
  });
  const { outcome } = await acquire(URL_OK, serve(body));
  assert.deepEqual(outcome, { kind: 'invalid', reason: 'too_large' });
  assert.ok(pulled <= 10, `read ${pulled} MiB`);
});

test('PIX-14 a missing file is expired; other failures are unavailable', async () => {
  for (const [respond, kind] of [
    [serve(new Uint8Array(), { status: 404 }), 'expired'],
    [serve(new Uint8Array(), { status: 410 }), 'expired'],
    [serve(new Uint8Array(), { status: 500 }), 'unavailable'],
    [transportFailure, 'unavailable'],
  ]) {
    const { outcome } = await acquire(URL_OK, respond);
    assert.equal(outcome.kind, kind);
  }
});
