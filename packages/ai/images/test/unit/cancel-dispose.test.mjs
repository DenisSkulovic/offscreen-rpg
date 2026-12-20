import assert from 'node:assert/strict';
import test from 'node:test';
import { createImageGenerator } from '../../dist/index.js';
import {
  CREDENTIAL,
  falConfig,
  json,
  REQUEST_ID,
  stubFetch,
  transportFailure,
} from './stub-fetch.mjs';

// Specification tests of the live cancellation and disposal (PIX-25, PIX-26, PIX-16).

const CANCEL_URL = `https://queue.fal.run/fal-ai/flux/requests/${REQUEST_ID}/cancel`;
const DISPOSE_URL = `https://api.fal.ai/v1/models/requests/${REQUEST_ID}/payloads`;

function withRoute(method, url, respond) {
  const stub = stubFetch([{ method, url, respond }]);
  return { g: createImageGenerator(falConfig(stub.fetch)), stub };
}

test('PIX-25 cancel is one PUT on the cancel URL under the owner and app, with the key', async () => {
  const { g, stub } = withRoute('PUT', CANCEL_URL, () =>
    json(200, { status: 'OK' }),
  );
  assert.deepEqual(await g.cancel(REQUEST_ID), { kind: 'cancelled' });
  assert.equal(stub.calls.length, 1);
  assert.equal(stub.calls[0].headers.get('authorization'), `Key ${CREDENTIAL}`);
});

test('PIX-25 the provider answers map to cancelled, cancel_requested, finished, not_found and unavailable, each one request', async () => {
  for (const [respond, expected] of [
    [() => json(200, { status: 'OK' }), { kind: 'cancelled' }],
    [
      () => json(202, { status: 'CANCELLATION_REQUESTED' }),
      { kind: 'cancel_requested' },
    ],
    [() => json(400, { status: 'ALREADY_COMPLETED' }), { kind: 'finished' }],
    [() => json(404, { status: 'NOT_FOUND' }), { kind: 'not_found' }],
    [
      () => json(400, { detail: 'other' }),
      { kind: 'unavailable', reason: 'http_status' },
    ],
    [
      () => json(405, { detail: 'x' }),
      { kind: 'unavailable', reason: 'http_status' },
    ],
    [
      () => json(500, { detail: 'x' }),
      { kind: 'unavailable', reason: 'http_status' },
    ],
    [
      () =>
        new Response(null, { status: 302, headers: { location: CANCEL_URL } }),
      { kind: 'unavailable', reason: 'http_status' },
    ],
    [transportFailure, { kind: 'unavailable', reason: 'transport' }],
  ]) {
    const { g, stub } = withRoute('PUT', CANCEL_URL, respond);
    assert.deepEqual(await g.cancel(REQUEST_ID), expected);
    assert.equal(stub.calls.length, 1);
  }
});

test('PIX-26 dispose is one DELETE on the payloads URL with the key', async () => {
  const { g, stub } = withRoute('DELETE', DISPOSE_URL, () =>
    json(200, { cdn_delete_results: [{ link: 'x', exception: null }] }),
  );
  assert.deepEqual(await g.dispose(REQUEST_ID), { kind: 'disposed' });
  assert.equal(stub.calls.length, 1);
  assert.equal(stub.calls[0].headers.get('authorization'), `Key ${CREDENTIAL}`);
});

test('PIX-26 disposed only when every output file reports no exception; anything partial or unreadable is unavailable', async () => {
  const unavailable = { kind: 'unavailable', reason: 'http_status' };
  for (const [respond, expected] of [
    [() => json(200, { cdn_delete_results: [] }), { kind: 'disposed' }],
    [
      () =>
        json(200, {
          cdn_delete_results: [
            { link: 'a', exception: null },
            { link: 'b', exception: null },
          ],
        }),
      { kind: 'disposed' },
    ],
    [
      () =>
        json(200, {
          cdn_delete_results: [
            { link: 'a', exception: null },
            { link: 'b', exception: 'denied' },
          ],
        }),
      unavailable,
    ],
    [() => json(200, {}), unavailable],
    [() => json(200, { cdn_delete_results: 'x' }), unavailable],
    [() => json(200, { cdn_delete_results: [null] }), unavailable],
    [() => json(400, { detail: 'in progress' }), { kind: 'not_finished' }],
    [() => json(404, { detail: 'x' }), { kind: 'not_found' }],
    [() => json(403, { detail: 'x' }), unavailable],
    [() => json(500, { detail: 'x' }), unavailable],
    [transportFailure, { kind: 'unavailable', reason: 'transport' }],
  ]) {
    const { g, stub } = withRoute('DELETE', DISPOSE_URL, respond);
    assert.deepEqual(await g.dispose(REQUEST_ID), expected);
    assert.equal(stub.calls.length, 1);
  }
});

test('PIX-16 PIX-26 an outcome carries no provider body or credential', async () => {
  const { g } = withRoute('DELETE', DISPOSE_URL, () =>
    json(200, { cdn_delete_results: [{ exception: `secret ${CREDENTIAL}` }] }),
  );
  const text = JSON.stringify(await g.dispose(REQUEST_ID));
  assert.ok(!text.includes('secret'));
  assert.ok(!text.includes(CREDENTIAL));
});

test('PIX-25 PIX-26 a caller abort ends the call as aborted', async () => {
  const controller = new AbortController();
  const stub = stubFetch([
    {
      method: 'PUT',
      url: CANCEL_URL,
      respond: () => {
        controller.abort();
        return transportFailure();
      },
    },
  ]);
  const g = createImageGenerator(falConfig(stub.fetch));
  assert.deepEqual(await g.cancel(REQUEST_ID, { signal: controller.signal }), {
    kind: 'unavailable',
    reason: 'aborted',
  });
});
