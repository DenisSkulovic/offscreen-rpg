import assert from 'node:assert/strict';
import test from 'node:test';
import { createImageGenerator } from '../../dist/index.js';
import {
  accepted,
  CREDENTIAL,
  falConfig,
  json,
  REQUEST_ID,
  request,
  stubFetch,
  SUBMIT_URL,
  transportFailure,
} from './stub-fetch.mjs';

// Specification tests of the live submission (PIX-6 to PIX-8, PIX-16).

function submitWith(respond, { permit = () => true, signal } = {}) {
  const stub = stubFetch([{ method: 'POST', url: SUBMIT_URL, respond }]);
  const g = createImageGenerator(falConfig(stub.fetch));
  const job = g.prepare(request);
  const seen = [];
  const outcome = g.submit(job, {
    permit: (body) => {
      seen.push(body);
      return permit(body);
    },
    signal,
  });
  return { outcome, stub, job, seen };
}

test('PIX-6 the permit sees the exact bytes before any I/O, and those bytes are sent', async () => {
  const { outcome, stub, job, seen } = submitWith(() => accepted());
  assert.deepEqual(await outcome, { kind: 'accepted', requestId: REQUEST_ID });
  assert.deepEqual(seen, [job.body]);
  assert.equal(stub.calls.length, 1);
  assert.equal(stub.calls[0].body, job.body);
});

test('PIX-6 a refused permit sends nothing and is not_sent', async () => {
  const { outcome, stub } = submitWith(() => accepted(), {
    permit: () => false,
  });
  assert.deepEqual(await outcome, {
    kind: 'not_sent',
    reason: 'permit_refused',
  });
  assert.equal(stub.calls.length, 0);
});

test('PIX-6 a permit that returns a non-boolean truthy value sends nothing', async () => {
  const { outcome, stub } = submitWith(() => accepted(), {
    permit: () => 'yes',
  });
  assert.equal((await outcome).kind, 'not_sent');
  assert.equal(stub.calls.length, 0);
});

test('PIX-6 an already aborted signal sends nothing and asks no permit', async () => {
  const controller = new AbortController();
  controller.abort();
  const { outcome, stub, seen } = submitWith(() => accepted(), {
    signal: controller.signal,
  });
  assert.deepEqual(await outcome, { kind: 'not_sent', reason: 'aborted' });
  assert.equal(stub.calls.length, 0);
  assert.equal(seen.length, 0);
});

test('PIX-23 the submission carries the credential only in Authorization and the no-retry, no-fallback, no-store and expiry headers', async () => {
  const { outcome, stub } = submitWith(() => accepted());
  await outcome;
  const { headers, url } = stub.calls[0];
  assert.equal(url, SUBMIT_URL);
  assert.equal(headers.get('authorization'), `Key ${CREDENTIAL}`);
  assert.equal(headers.get('x-fal-no-retry'), '1');
  assert.equal(headers.get('x-app-fal-disable-fallback'), 'true');
  assert.equal(headers.get('x-fal-store-io'), '0');
  assert.deepEqual(
    JSON.parse(headers.get('x-fal-object-lifecycle-preference')),
    {
      expiration_duration_seconds: 3600,
      initial_acl: { default: 'forbid' },
    },
  );
  for (const [name, value] of headers) {
    if (name !== 'authorization') {
      assert.ok(!value.includes(CREDENTIAL), name);
    }
  }
});

for (const [name, respond] of [
  ['502', () => json(502, { detail: 'bad gateway' })],
  ['503', () => json(503, { detail: 'unavailable' })],
  ['504', () => json(504, { detail: 'timeout' })],
  ['429', () => json(429, { detail: 'too many' })],
  [
    'a redirect',
    () =>
      new Response(null, {
        status: 307,
        headers: { location: 'https://queue.falrun.com/fal-ai/flux/schnell' },
      }),
  ],
  ['a transport failure after connecting', transportFailure],
  [
    'a connection failure',
    () => {
      const error = new TypeError('fetch failed');
      error.cause = Object.assign(new Error('connect ECONNREFUSED'), {
        code: 'ECONNREFUSED',
        syscall: 'connect',
      });
      throw error;
    },
  ],
]) {
  test(`PIX-7 ${name} is sent once: no client retry and no backup host`, async () => {
    const { outcome, stub } = submitWith(respond);
    const result = await outcome;
    assert.equal(result.kind, 'unknown');
    assert.equal(stub.calls.length, 1);
    assert.equal(stub.calls[0].url, SUBMIT_URL);
  });
}

test('PIX-8 an error status is unknown, carrying the request id the response named', async () => {
  const { outcome } = submitWith(() =>
    json(500, { detail: 'internal' }, { 'x-fal-request-id': REQUEST_ID }),
  );
  assert.deepEqual(await outcome, {
    kind: 'unknown',
    reason: 'http_status',
    requestId: REQUEST_ID,
  });
});

test('PIX-8 a client error status is still unknown, never not_sent', async () => {
  const { outcome } = submitWith(() => json(422, { detail: 'invalid' }));
  assert.deepEqual(await outcome, { kind: 'unknown', reason: 'http_status' });
});

test('PIX-8 a success without a usable request id is unknown', async () => {
  for (const body of [{}, { request_id: '' }, { request_id: 'a/b' }]) {
    const { outcome } = submitWith(() => json(200, body));
    assert.deepEqual(await outcome, { kind: 'unknown', reason: 'malformed' });
  }
});

test('PIX-8 a lost response is unknown with reason transport', async () => {
  const { outcome } = submitWith(transportFailure);
  assert.deepEqual(await outcome, { kind: 'unknown', reason: 'transport' });
});

test('PIX-8 an abort during the request is unknown, not not_sent', async () => {
  const controller = new AbortController();
  const { outcome } = submitWith(
    (init) =>
      new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
        controller.abort();
      }),
    { signal: controller.signal },
  );
  assert.deepEqual(await outcome, { kind: 'unknown', reason: 'aborted' });
});

test('PIX-16 an outcome carries no prompt, credential or provider body', async () => {
  const { outcome } = submitWith(() =>
    json(500, { detail: `secret ${request.prompt}` }),
  );
  const text = JSON.stringify(await outcome);
  assert.ok(!text.includes(request.prompt));
  assert.ok(!text.includes('secret'));
  assert.ok(!text.includes(CREDENTIAL));
});
