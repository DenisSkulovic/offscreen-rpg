import assert from 'node:assert/strict';
import test from 'node:test';
import { createImageGenerator } from '../../dist/index.js';
import {
  falConfig,
  json,
  REQUEST_ID,
  RESULT_URL,
  STATUS_URL,
  stubFetch,
  transportFailure,
} from './stub-fetch.mjs';

// Specification tests of the live status and result reads (PIX-9 to PIX-11).

function withRoute(method, url, respond) {
  const stub = stubFetch([{ method, url, respond }]);
  return { g: createImageGenerator(falConfig(stub.fetch)), stub };
}

const unresolved = { state: 'unresolved', effectId: REQUEST_ID };

for (const [status, kind] of [
  ['IN_QUEUE', 'queued'],
  ['IN_PROGRESS', 'running'],
  ['COMPLETED', 'completed'],
]) {
  test(`PIX-9 ${status} is ${kind}, in one GET`, async () => {
    const { g, stub } = withRoute('GET', STATUS_URL, () =>
      json(status === 'COMPLETED' ? 200 : 202, {
        status,
        request_id: REQUEST_ID,
      }),
    );
    assert.deepEqual(await g.status(REQUEST_ID), { kind });
    assert.equal(stub.calls.length, 1);
    assert.equal(stub.calls[0].method, 'GET');
  });
}

test('PIX-9 COMPLETED with an error is failed with its error type and the charge evidence', async () => {
  const { g } = withRoute('GET', STATUS_URL, () =>
    json(200, {
      status: 'COMPLETED',
      error: 'Runner crashed with your prompt text',
      error_type: 'runner_failure',
    }),
  );
  assert.deepEqual(await g.status(REQUEST_ID), {
    kind: 'failed',
    errorType: 'runner_failure',
    charge: unresolved,
  });
});

test('PIX-9 an unrecognized error type is reported as a fixed label', async () => {
  const { g } = withRoute('GET', STATUS_URL, () =>
    json(200, { status: 'COMPLETED', error: 'x', error_type: 'Weird Type!' }),
  );
  assert.equal((await g.status(REQUEST_ID)).errorType, 'unrecognized');
});

test('PIX-9 not found is not_found; other failures are unavailable, each one request', async () => {
  for (const [respond, kind] of [
    [() => json(404, { detail: 'not found' }), 'not_found'],
    [() => json(500, { detail: 'x' }), 'unavailable'],
    [() => json(503, { detail: 'x' }), 'unavailable'],
    [() => json(401, { detail: 'x' }), 'unavailable'],
    [
      () =>
        new Response(null, { status: 302, headers: { location: STATUS_URL } }),
      'unavailable',
    ],
    [() => json(200, { status: 'SOMETHING' }), 'unavailable'],
    [transportFailure, 'unavailable'],
  ]) {
    const { g, stub } = withRoute('GET', STATUS_URL, respond);
    assert.equal((await g.status(REQUEST_ID)).kind, kind);
    assert.equal(stub.calls.length, 1);
  }
});

const output = (images, extra = {}) => ({
  images,
  timings: {},
  seed: 1,
  has_nsfw_concepts: images.map(() => false),
  prompt: 'p',
  ...extra,
});
const image = {
  url: 'https://v3.fal.media/files/rabbit/abc.jpg',
  width: 512,
  height: 512,
  content_type: 'image/jpeg',
};

test('PIX-10 PIX-24 one https image is succeeded, its URL unchanged, with its declared type and dimensions', async () => {
  const { g, stub } = withRoute('GET', RESULT_URL, () =>
    json(200, output([image]), { 'x-fal-billable-units': '0.262144' }),
  );
  assert.deepEqual(await g.result(REQUEST_ID), {
    kind: 'succeeded',
    image: {
      url: image.url,
      contentType: 'image/jpeg',
      width: 512,
      height: 512,
    },
    flagged: false,
    charge: { ...unresolved, billableUnits: '0.262144' },
  });
  assert.equal(stub.calls.length, 1);
});

test('PIX-10 a flagged image is succeeded and flagged', async () => {
  const { g } = withRoute('GET', RESULT_URL, () =>
    json(200, output([image], { has_nsfw_concepts: [true] })),
  );
  const outcome = await g.result(REQUEST_ID);
  assert.equal(outcome.kind, 'succeeded');
  assert.equal(outcome.flagged, true);
});

test('PIX-10 a result that is not exactly one https image is invalid, with the charge evidence', async () => {
  for (const body of [
    output([]),
    output([image, image]),
    output([{ ...image, url: 'http://v3.fal.media/files/a.jpg' }]),
    output([{ ...image, url: 'not a url' }]),
    { detail: 'failed' },
    'text',
  ]) {
    const { g } = withRoute('GET', RESULT_URL, () => json(200, body));
    assert.deepEqual(await g.result(REQUEST_ID), {
      kind: 'invalid',
      charge: unresolved,
    });
  }
});

test('PIX-10 a missing result is expired; other failures are unavailable', async () => {
  for (const [respond, kind] of [
    [() => json(404, { detail: 'gone' }), 'expired'],
    [() => json(500, { detail: 'x' }), 'unavailable'],
    [() => json(400, { detail: 'still running' }), 'unavailable'],
    [transportFailure, 'unavailable'],
  ]) {
    const { g, stub } = withRoute('GET', RESULT_URL, respond);
    assert.equal((await g.result(REQUEST_ID)).kind, kind);
    assert.equal(stub.calls.length, 1);
  }
});

test('PIX-11 billable units that are not a decimal number are left out', async () => {
  const { g } = withRoute('GET', RESULT_URL, () =>
    json(200, output([image]), { 'x-fal-billable-units': '1e9' }),
  );
  assert.deepEqual((await g.result(REQUEST_ID)).charge, unresolved);
});

test('PIX-21 a provider response body over the bound is unavailable', async () => {
  const { g } = withRoute('GET', RESULT_URL, () =>
    json(200, output([image], { prompt: 'x'.repeat(300 * 1024) })),
  );
  assert.equal((await g.result(REQUEST_ID)).kind, 'unavailable');
});
