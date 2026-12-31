import assert from 'node:assert/strict';
import { test } from 'vitest';
import { jpeg } from '../../test/fixtures/images.js';
import { FalImageClient } from './fal-image.client.js';
import { SingleSendClient } from './single-send.client.js';

const KEY = 'key-id:key-secret';
const ID = '764cabcf-b745-4b3e-ae38-1200304cf45b';
const REQUESTS = `https://queue.fal.run/fal-ai/flux/requests/${ID}`;
const TOKEN_URL =
  'https://rest.fal.ai/storage/auth/token?storage_type=fal-cdn-v3';
const MEDIA = 'https://v3.fal.media/files/rabbit/abc.jpg';
const job = {
  body: '{"prompt":"p"}',
  sha256: 's',
  quoteMicrousd: 1n,
  width: 640,
  height: 480,
};

interface Call {
  url: string;
  method: string | undefined;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal | undefined;
}

/** The client over the package's one sender, with the network answered in turn. */
function client(...answers: (() => Response)[]) {
  const calls: Call[] = [];
  const fetch = (input: string | URL | Request, init?: RequestInit) => {
    assert.ok(typeof input === 'string');
    calls.push({
      url: input,
      method: init?.method,
      headers: Object.fromEntries(new Headers(init?.headers)),
      body: init?.body,
      signal: init?.signal ?? undefined,
    });
    const answer = answers[calls.length - 1];
    assert.ok(answer, `unexpected request ${input}`);
    return Promise.resolve(answer());
  };
  const sender = new SingleSendClient(fetch);
  const endpoint = { model: 'fal-ai/flux/schnell', credentials: KEY };
  return { fal: new FalImageClient(sender, endpoint), calls };
}

const json =
  (status: number, body: unknown, headers: Record<string, string> = {}) =>
  () =>
    new Response(JSON.stringify(body), { status, headers });

/** An answer that only declares its length, so no case builds a large body. */
const declaring = (bytes: number, body: unknown = {}) =>
  json(200, body, { 'content-length': String(bytes) });

test("PIX-23 PIX-32 PIX-37 PIX-38 PIX-39 PIX-40 PIX-41 the submission posts the exact bytes to the model's queue endpoint with the key only in Authorization and the no-retry, no-fallback, no-store and private expiry headers", async () => {
  const { fal, calls } = client(json(200, { request_id: ID }));
  assert.deepEqual(await fal.submit(job, undefined), {
    kind: 'accepted',
    requestId: ID,
  });
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.ok(call);
  assert.equal(call.method, 'POST');
  assert.equal(call.url, 'https://queue.fal.run/fal-ai/flux/schnell');
  assert.equal(call.body, job.body);
  const lifecycle = call.headers['x-fal-object-lifecycle-preference'] ?? '';
  assert.deepEqual(JSON.parse(lifecycle), {
    expiration_duration_seconds: 3600,
    initial_acl: { default: 'forbid' },
  });
  assert.deepEqual(call.headers, {
    authorization: `Key ${KEY}`,
    'content-type': 'application/json',
    'x-fal-no-retry': '1',
    'x-app-fal-disable-fallback': 'true',
    'x-fal-store-io': '0',
    'x-fal-object-lifecycle-preference': lifecycle,
  });
  assert.equal(lifecycle.includes(KEY), false);
});

test('PIX-7 PIX-9 PIX-10 PIX-25 PIX-26 PIX-37 each read, cancel and delete is one request at its own address with the key', async () => {
  const cases = [
    ['status', 'GET', `${REQUESTS}/status`],
    ['result', 'GET', REQUESTS],
    ['cancel', 'PUT', `${REQUESTS}/cancel`],
    [
      'dispose',
      'DELETE',
      `https://api.fal.ai/v1/models/requests/${ID}/payloads`,
    ],
  ] as const;
  for (const [operation, method, url] of cases) {
    const { fal, calls } = client(json(404, {}));
    await fal[operation](ID, undefined);
    assert.equal(calls.length, 1, operation);
    assert.equal(calls[0]?.method, method, operation);
    assert.equal(calls[0].url, url, operation);
    assert.deepEqual(calls[0].headers, { authorization: `Key ${KEY}` });
    assert.equal(calls[0].body, undefined);
  }
});

test.fails(
  'PIX-42 an order whose answer breaks off keeps the request id its header named',
  async () => {
    const breaking = () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            controller.error(new Error('reset'));
          },
        }),
        { status: 200, headers: { 'x-fal-request-id': ID } },
      );
    assert.deepEqual(await client(breaking).fal.submit(job, undefined), {
      kind: 'unknown',
      reason: 'transport',
      requestId: ID,
    });
  },
);

test.fails(
  'PIX-42 an order whose answer is too large keeps the request id its header named',
  async () => {
    const oversized = () =>
      new Response('{}', {
        status: 200,
        headers: {
          'content-length': '100000000',
          'x-fal-request-id': ID,
        },
      });
    assert.deepEqual(await client(oversized).fal.submit(job, undefined), {
      kind: 'unknown',
      reason: 'malformed',
      requestId: ID,
    });
  },
);

test('PIX-26 a job may be deleted again, with one more request and its own answer', async () => {
  const deleted = json(200, { cdn_delete_results: [] });
  const { fal, calls } = client(deleted, deleted, json(404, {}));
  assert.deepEqual(
    [
      await fal.dispose(ID, undefined),
      await fal.dispose(ID, undefined),
      await fal.dispose(ID, undefined),
    ],
    [{ kind: 'disposed' }, { kind: 'disposed' }, { kind: 'not_found' }],
  );
  assert.equal(calls.length, 3);
});

test('PIX-9 PIX-10 PIX-43 PIX-50 PIX-51 each operation reads its answer as its own outcome', async () => {
  const answer = json(404, {});
  assert.deepEqual(await client(answer).fal.status(ID, undefined), {
    kind: 'not_found',
  });
  assert.deepEqual(await client(answer).fal.result(ID, undefined), {
    kind: 'expired',
  });
  assert.deepEqual(await client(json(202, {})).fal.cancel(ID, undefined), {
    kind: 'cancel_requested',
  });
  assert.deepEqual(await client(json(400, {})).fal.dispose(ID, undefined), {
    kind: 'not_finished',
  });
  const completed = await client(
    json(200, { status: 'COMPLETED', error: 'x' }),
  ).fal.status(ID, undefined);
  assert.deepEqual('charge' in completed && completed.charge, {
    state: 'unresolved',
    effectId: ID,
  });
});

test('PIX-21 a queue or platform response is read up to 256 KiB and no further', async () => {
  const body = { status: 'IN_QUEUE' };
  assert.deepEqual(
    await client(declaring(262_144, body)).fal.status(ID, undefined),
    { kind: 'queued' },
  );
  assert.deepEqual(
    await client(declaring(262_145, body)).fal.status(ID, undefined),
    { kind: 'unavailable', reason: 'malformed' },
  );
  assert.deepEqual(
    await client(declaring(262_145)).fal.submit(job, undefined),
    { kind: 'unknown', reason: 'malformed' },
  );
});

const token = json(200, { token: 'storage-token', expires_at: 'x' });
const file =
  (headers: Record<string, string> = {}) =>
  () =>
    new Response(Buffer.from(jpeg(640, 480)), {
      headers: { 'content-type': 'image/jpeg', ...headers },
    });
const image = { url: MEDIA };
const size = { width: 640, height: 480 };

test('PIX-14 PIX-37 PIX-52 the key buys a storage token of at most five minutes, and only that token goes with the download', async () => {
  const { fal, calls } = client(token, file());
  assert.equal((await fal.acquire(image, size, undefined)).kind, 'acquired');
  assert.equal(calls.length, 2);
  const [exchange, download] = calls;
  assert.ok(exchange && download);
  assert.equal(exchange.method, 'POST');
  assert.equal(exchange.url, TOKEN_URL);
  assert.deepEqual(exchange.headers, {
    authorization: `Key ${KEY}`,
    'content-type': 'application/json',
  });
  assert.equal(exchange.body, '{"expiration_seconds":300}');
  assert.equal(download.method, 'GET');
  assert.equal(download.url, MEDIA);
  assert.deepEqual(download.headers, {
    authorization: 'Bearer storage-token',
  });
});

test('PIX-13 an untrusted URL is refused and nothing is fetched', async () => {
  const { fal, calls } = client();
  const outcome = await fal.acquire(
    { url: 'https://169.254.169.254/latest' },
    size,
    undefined,
  );
  assert.deepEqual(outcome, { kind: 'refused' });
  assert.equal(calls.length, 0);
});

test('PIX-45 PIX-47 PIX-52 an exchange that gives no token is unavailable with why, and nothing is downloaded', async () => {
  for (const [exchange, reason, lasting] of [
    [json(401, { detail: 'no' }), 'http_status', true],
    [json(429, { detail: 'no' }), 'http_status'],
    [json(200, { token: '' }), 'malformed'],
    [declaring(16_385, { token: 'storage-token' }), 'malformed'],
    [
      () => {
        throw new TypeError('fetch failed');
      },
      'transport',
    ],
  ] as const) {
    const { fal, calls } = client(exchange);
    assert.deepEqual(await fal.acquire(image, size, undefined), {
      kind: 'unavailable',
      reason,
      ...(lasting && { lasting }),
    });
    assert.equal(calls.length, 1);
  }
});

test('PIX-21 a token answer of 16 KiB is still read', async () => {
  const { fal } = client(declaring(16_384, { token: 'storage-token' }), file());
  assert.equal((await fal.acquire(image, size, undefined)).kind, 'acquired');
});

test('PIX-21 an image of 8 MiB is downloaded and a byte more is too large', async () => {
  const at = client(token, file({ 'content-length': '8388608' }));
  assert.equal((await at.fal.acquire(image, size, undefined)).kind, 'acquired');
  const over = client(token, file({ 'content-length': '8388609' }));
  assert.deepEqual(await over.fal.acquire(image, size, undefined), {
    kind: 'invalid',
    reason: 'too_large',
  });
});

test("PIX-22 the caller's signal reaches every request", async () => {
  const caller = new AbortController();
  const { fal, calls } = client(
    json(200, {}),
    json(404, {}),
    json(404, {}),
    json(404, {}),
    json(404, {}),
    token,
    file(),
  );
  await fal.submit(job, caller.signal);
  await fal.status(ID, caller.signal);
  await fal.result(ID, caller.signal);
  await fal.cancel(ID, caller.signal);
  await fal.dispose(ID, caller.signal);
  await fal.acquire(image, size, caller.signal);
  assert.equal(calls.length, 7);
  caller.abort();
  assert.deepEqual(
    calls.map((call) => call.signal?.aborted),
    [true, true, true, true, true, true, true],
  );
});
