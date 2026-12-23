import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createModelServices,
  TransportRefused,
} from '../../dist/execution/index.js';
// Implementation detail of `prepareWire` (MOD-7), not exported.
import { WireCaptured } from '../../dist/execution/transport/transport.errors.js';
import { transportOf } from '../fixtures/transport.mjs';

const BASE = 'https://provider.invalid/api/v1';
const URL_OK = `${BASE}/chat/completions`;
const bounds = {
  baseURL: BASE,
  endpointPath: '/chat/completions',
  maxRequestBytes: 64,
  maxResponseBytes: 16,
  effectIdHeaders: ['x-generation-id', 'x-request-id'],
};
const post = (body = '{"a":1}', init = {}) => ({
  method: 'POST',
  body,
  ...init,
});
const scripted = (script, over = {}) =>
  transportOf({ kind: 'scripted', script, ...bounds, ...over });
const ctx = (over = {}) => ({
  consume: () => true,
  onEffectId: () => undefined,
  signal: new AbortController().signal,
  ...over,
});
const text = (response) => response.text();

test('MOD-3 MOD-6: the scripted transport receives exactly the bytes the permit port saw', async () => {
  const seen = [];
  const consumed = [];
  const transport = scripted((wire) => (seen.push(wire), new Response('ok')));
  const response = await transport.fetchFor(
    ctx({ consume: (b) => (consumed.push(b), true) }),
  )(URL_OK, post());
  assert.equal(await text(response), 'ok');
  assert.deepEqual(
    seen.map((b) => Buffer.from(b).toString()),
    ['{"a":1}'],
  );
  assert.deepEqual(
    consumed.map((b) => Buffer.from(b).toString()),
    ['{"a":1}'],
  );
});

test('MOD-3: a refused permit sends nothing', async () => {
  let calls = 0;
  const transport = scripted(() => ((calls += 1), new Response('x')));
  await assert.rejects(
    transport.fetchFor(ctx({ consume: () => false }))(URL_OK, post()),
    (error) => error instanceof TransportRefused && error.reason === 'permit',
  );
  assert.equal(calls, 0);
});

test('MOD-2: URL, method and oversize request are refused before the permit and the send', async () => {
  let calls = 0;
  let consumed = 0;
  const transport = scripted(() => ((calls += 1), new Response('x')));
  const f = transport.fetchFor(ctx({ consume: () => ((consumed += 1), true) }));
  const reason = (p) =>
    p.then(
      () => 'sent',
      (error) => error.reason,
    );
  assert.equal(await reason(f(`${BASE}/other`, post())), 'url');
  assert.equal(await reason(f(`${URL_OK}?x=1`, post())), 'url');
  assert.equal(
    await reason(f(URL_OK, { method: 'PUT', body: '{}' })),
    'method',
  );
  assert.equal(await reason(f(URL_OK, post('x'.repeat(65)))), 'request-size');
  assert.deepEqual([calls, consumed], [0, 0]);
});

test('MOD-4: a redirect response is refused and never followed', async () => {
  const transport = scripted(
    () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://elsewhere.invalid/' },
      }),
  );
  await assert.rejects(transport.fetchFor(ctx())(URL_OK, post()), TypeError);
});

test('MOD-6: live sends through the global fetch with redirect error and the caller signal', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => (
    calls.push([url, init]),
    new Response('ok')
  );
  try {
    const transport = transportOf({
      kind: 'live',
      apiKey: 'dummy',
      ...bounds,
    });
    const controller = new AbortController();
    const response = await transport.fetchFor(
      ctx({ signal: controller.signal }),
    )(URL_OK, post());
    assert.equal(await text(response), 'ok');
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], URL_OK);
    assert.equal(calls[0][1].redirect, 'error');
    assert.equal(calls[0][1].method, 'POST');
    assert.equal(Buffer.from(calls[0][1].body).toString(), '{"a":1}');
    assert.deepEqual(transport.providerSettings(), {
      baseURL: BASE,
      apiKey: 'dummy',
    });
  } finally {
    globalThis.fetch = original;
  }
});

test('MOD-5: a response over the response bound errors the body', async () => {
  const counted = [];
  const transport = scripted(() => new Response('0123456789'.repeat(2)));
  const response = await transport.fetchFor(
    ctx({ guard: { recordRawBytes: (n) => counted.push(n) } }),
  )(URL_OK, post());
  await assert.rejects(
    text(response),
    (error) =>
      error instanceof TransportRefused && error.reason === 'response-size',
  );
  assert.equal(
    counted.reduce((a, b) => a + b, 0),
    20,
  );
});

test('MOD-20: the header effect id is delivered once, first non-empty header wins, and never delays the body', async () => {
  const ids = [];
  const transport = scripted(
    () =>
      new Response('ok', {
        headers: { 'x-generation-id': '  ', 'x-request-id': 'gen-1' },
      }),
  );
  const response = await transport.fetchFor(
    ctx({
      onEffectId: (id) => {
        ids.push(id);
        return new Promise(() => undefined);
      },
    }),
  )(URL_OK, post());
  assert.equal(await text(response), 'ok');
  assert.deepEqual(ids, ['gen-1']);
});

test('MOD-20: a throwing or rejecting effect-id port never reaches the consumer; no header means no call', async () => {
  const withHeader = scripted(
    () => new Response('ok', { headers: { 'x-generation-id': 'g' } }),
  );
  const a = await withHeader.fetchFor(
    ctx({
      onEffectId: () => {
        throw new Error('boom');
      },
    }),
  )(URL_OK, post());
  assert.equal(await text(a), 'ok');
  const b = await withHeader.fetchFor(
    ctx({ onEffectId: () => Promise.reject(new Error('boom')) }),
  )(URL_OK, post());
  assert.equal(await text(b), 'ok');
  let calls = 0;
  const bare = scripted(() => new Response('ok'));
  assert.equal(
    await text(
      await bare.fetchFor(
        ctx({
          onEffectId: () => {
            calls += 1;
          },
        }),
      )(URL_OK, post()),
    ),
    'ok',
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 0);
});

test('capture stores the exact bytes, throws WireCaptured and makes no send or permit call', async () => {
  let calls = 0;
  let consumed = 0;
  const transport = scripted(() => ((calls += 1), new Response('x')));
  const capture = {};
  await assert.rejects(
    transport.fetchFor(
      ctx({ capture, consume: () => ((consumed += 1), true) }),
    )(URL_OK, post()),
    WireCaptured,
  );
  assert.equal(Buffer.from(capture.bytes).toString(), '{"a":1}');
  assert.deepEqual([calls, consumed], [0, 0]);
});

const create = (transport) =>
  createModelServices({
    transport,
    model: 'openai/gpt-4o-mini',
    routing: {
      only: ['openai'],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
    },
    caps: { events: 1, textUnits: 1, metadataBytes: 1, rawBytes: 1 },
  });

test('MOD-1: an unknown kind and invalid bounds throw', () => {
  const live = { kind: 'live', apiKey: 'k', ...bounds };
  assert.doesNotThrow(() => create(live));
  for (const refused of [
    { kind: 'mock', ...bounds },
    { ...live, maxRequestBytes: 0 },
    { ...live, endpointPath: '/other' },
    { ...live, baseURL: 'file:///x' },
  ]) {
    assert.throws(() => create(refused), TypeError);
  }
});
