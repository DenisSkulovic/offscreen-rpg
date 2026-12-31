import assert from 'node:assert/strict';
import { test } from 'vitest';
import { answered, lost } from '../../test/fixtures/sent.js';
import {
  readResultResponse,
  readStatusResponse,
  readSubmitResponse,
  requireFalConfig,
} from './fal-job.rules.js';

const ID = '764cabcf-b745-4b3e-ae38-1200304cf45b';
const unresolved = { state: 'unresolved', effectId: ID };
const down = { kind: 'unavailable', reason: 'http_status' };

test('PIX-1 a live generator needs a credential, an endpoint model and a positive safe price', () => {
  const good = {
    kind: 'fal',
    credentials: 'k',
    model: 'fal-ai/flux/schnell',
    unitPriceMicrousd: 1,
  } as const;
  assert.doesNotThrow(() => {
    requireFalConfig(good);
  });
  for (const bad of [
    { ...good, credentials: '' },
    { ...good, model: 'flux' },
    { ...good, unitPriceMicrousd: 0 },
  ]) {
    assert.throws(() => {
      requireFalConfig(bad);
    }, TypeError);
  }
  assert.throws(() => {
    Reflect.apply(requireFalConfig, undefined, [
      { ...good, credentials: undefined },
    ]);
  }, TypeError);
});

test('PIX-8 a successful response with a request id is accepted, whatever the 2xx', () => {
  for (const status of [200, 299]) {
    assert.deepEqual(readSubmitResponse(answered(status, { request_id: ID })), {
      kind: 'accepted',
      requestId: ID,
    });
  }
});

test('PIX-8 a success without a usable request id is unknown', () => {
  for (const body of [
    {},
    { request_id: '' },
    { request_id: 'a/b' },
    { request_id: 7 },
    'not json',
  ]) {
    assert.deepEqual(readSubmitResponse(answered(200, body)), {
      kind: 'unknown',
      reason: 'malformed',
    });
  }
});

test('PIX-8 PIX-42 an error status is unknown, never not_sent, carrying the request id the response named', () => {
  for (const status of [199, 300, 307, 422, 429, 500, 502, 503, 504]) {
    assert.deepEqual(
      readSubmitResponse(answered(status, { request_id: ID })),
      { kind: 'unknown', reason: 'http_status' },
      String(status),
    );
  }
  assert.deepEqual(
    readSubmitResponse(answered(500, {}, { 'x-fal-request-id': ID })),
    { kind: 'unknown', reason: 'http_status', requestId: ID },
  );
  assert.deepEqual(
    readSubmitResponse(answered(500, {}, { 'x-fal-request-id': 'a/b' })),
    { kind: 'unknown', reason: 'http_status' },
  );
});

test.fails(
  'PIX-42 a success with a damaged body keeps the request id its header named',
  () => {
    assert.deepEqual(
      readSubmitResponse(answered(200, 'not json', { 'x-fal-request-id': ID })),
      { kind: 'unknown', reason: 'malformed', requestId: ID },
    );
  },
);

test('PIX-8 PIX-47 a lost, late or aborted send is unknown with that reason', () => {
  for (const reason of [
    'transport',
    'deadline',
    'aborted',
    'malformed',
  ] as const) {
    assert.deepEqual(readSubmitResponse({ kind: 'failed', reason }), {
      kind: 'unknown',
      reason,
    });
  }
});

test('PIX-9 IN_QUEUE is queued, IN_PROGRESS running and COMPLETED completed', () => {
  for (const [status, kind] of [
    ['IN_QUEUE', 'queued'],
    ['IN_PROGRESS', 'running'],
    ['COMPLETED', 'completed'],
  ] as const) {
    assert.deepEqual(
      readStatusResponse(answered(202, { status, request_id: ID }), ID),
      { kind },
    );
  }
  assert.deepEqual(
    readStatusResponse(answered(200, { status: 'COMPLETED', error: null }), ID),
    { kind: 'completed' },
  );
});

test('PIX-9 PIX-11 PIX-46 COMPLETED with an error is failed with its error type and the charge evidence', () => {
  const failed = (type: unknown) =>
    readStatusResponse(
      answered(200, {
        status: 'COMPLETED',
        error: 'Runner crashed with your prompt text',
        error_type: type,
      }),
      ID,
    );
  const longest = `a${'b'.repeat(63)}`;
  assert.deepEqual(failed('runner_failure'), {
    kind: 'failed',
    errorType: 'runner_failure',
    charge: unresolved,
  });
  assert.deepEqual(failed(longest), {
    kind: 'failed',
    errorType: longest,
    charge: unresolved,
  });
  for (const type of ['Weird Type!', `${longest}c`, '1abc', '', 5, undefined]) {
    assert.deepEqual(failed(type), {
      kind: 'failed',
      errorType: 'unrecognized',
      charge: unresolved,
    });
  }
});

test('PIX-43 PIX-45 PIX-47 not found is not_found; other failures are unavailable', () => {
  assert.deepEqual(readStatusResponse(answered(404), ID), {
    kind: 'not_found',
  });
  for (const sent of [
    answered(500, { status: 'COMPLETED' }),
    answered(503),
    answered(401),
    answered(302),
    answered(200, 'not json'),
  ]) {
    assert.deepEqual(readStatusResponse(sent, ID), down);
  }
  assert.deepEqual(
    readStatusResponse(answered(200, { status: 'SOMETHING' }), ID),
    { kind: 'unavailable', reason: 'malformed' },
  );
  assert.deepEqual(readStatusResponse(lost, ID), {
    kind: 'unavailable',
    reason: 'transport',
  });
});

const image = {
  url: 'https://v3.fal.media/files/rabbit/abc.jpg',
  width: 512,
  height: 512,
  content_type: 'image/jpeg',
};
const output = (images: unknown[], extra: object = {}) => ({
  images,
  timings: {},
  seed: 1,
  has_nsfw_concepts: images.map(() => false),
  prompt: 'p',
  ...extra,
});

test('PIX-10 PIX-11 PIX-46 PIX-48 one https image is succeeded, its URL unchanged, with its declared type and dimensions', () => {
  assert.deepEqual(
    readResultResponse(
      answered(200, output([image]), { 'x-fal-billable-units': '0.262144' }),
      ID,
    ),
    {
      kind: 'succeeded',
      image: {
        url: image.url,
        contentType: 'image/jpeg',
        width: 512,
        height: 512,
      },
      flagged: false,
      charge: { ...unresolved, billableUnits: '0.262144' },
    },
  );
});

test('PIX-46 a declared type or dimension that is not one is left out', () => {
  for (const extra of [
    { content_type: 1, width: 0, height: -1 },
    { content_type: null, width: 1.5, height: '512' },
    {},
  ]) {
    const outcome = readResultResponse(
      answered(200, output([{ url: image.url, ...extra }])),
      ID,
    );
    assert.equal(outcome.kind, 'succeeded');
    assert.deepEqual('image' in outcome && outcome.image, { url: image.url });
  }
});

test('PIX-44 a flagged image is succeeded and flagged, any other is not', () => {
  for (const [flags, flagged] of [
    [[true], true],
    [[false], false],
  ] as const) {
    const outcome = readResultResponse(
      answered(200, output([image], { has_nsfw_concepts: flags })),
      ID,
    );
    assert.equal('flagged' in outcome && outcome.flagged, flagged);
  }
});

test.fails(
  'PIX-59 a result without one readable safety check of its image is invalid',
  () => {
    const kinds = [
      undefined,
      null,
      true,
      [],
      ['true'],
      [null],
      [false, true],
    ].map(
      (flags) =>
        readResultResponse(
          answered(200, output([image], { has_nsfw_concepts: flags })),
          ID,
        ).kind,
    );
    assert.deepEqual(
      kinds,
      kinds.map(() => 'invalid'),
    );
  },
);

test('PIX-10 PIX-11 a result that is not exactly one https image is invalid, with the charge evidence', () => {
  for (const body of [
    output([]),
    output([image, image]),
    output([{ ...image, url: 'http://v3.fal.media/files/a.jpg' }]),
    output([{ ...image, url: 'not a url' }]),
    output([{ ...image, url: 1 }]),
    output(['x']),
    { images: 'x' },
    { detail: 'failed' },
    'text',
  ]) {
    assert.deepEqual(readResultResponse(answered(200, body), ID), {
      kind: 'invalid',
      charge: unresolved,
    });
  }
});

test('PIX-43 PIX-45 PIX-47 a missing result is expired; other failures are unavailable', () => {
  assert.deepEqual(readResultResponse(answered(404), ID), { kind: 'expired' });
  for (const status of [500, 503, 408, 429, 302]) {
    assert.deepEqual(
      readResultResponse(answered(status, output([image])), ID),
      down,
    );
  }
  for (const status of [400, 401, 403, 422]) {
    assert.deepEqual(
      readResultResponse(answered(status, output([image])), ID),
      { ...down, lasting: true },
    );
  }
  assert.deepEqual(readResultResponse(lost, ID), {
    kind: 'unavailable',
    reason: 'transport',
  });
});

test('PIX-48 billable units that are not a decimal number are left out', () => {
  const charge = (units: string) => {
    const outcome = readResultResponse(
      answered(200, output([image]), { 'x-fal-billable-units': units }),
      ID,
    );
    return 'charge' in outcome ? outcome.charge : undefined;
  };
  const widest = `${'1'.repeat(20)}.${'2'.repeat(12)}`;
  assert.deepEqual(charge(widest), { ...unresolved, billableUnits: widest });
  for (const units of [
    '1e9',
    '-1',
    '1.',
    '.5',
    '1'.repeat(21),
    `1.${'2'.repeat(13)}`,
  ]) {
    assert.deepEqual(charge(units), unresolved, units);
  }
});
