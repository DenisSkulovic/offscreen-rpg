import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

import {
  createTransport,
  TransportRefused,
  WireCaptured,
} from '../../dist/execution/transport.js';

const BASE = 'https://provider.invalid/api/v1';
const URL_OK = `${BASE}/chat/completions`;
const bounds = {
  baseURL: BASE,
  endpointPath: '/chat/completions',
  maxRequestBytes: 64,
  maxResponseBytes: 16,
  effectIdHeaders: ['x-generation-id', 'x-request-id'],
};
const bytesOf = (text) => new TextEncoder().encode(text);
const post = (body = '{"a":1}', init = {}) => ({
  method: 'POST',
  body,
  ...init,
});
const scripted = (script, over = {}) =>
  createTransport({ kind: 'scripted', script, ...bounds, ...over });
const ctx = (over = {}) => ({
  consume: () => true,
  onEffectId: () => undefined,
  signal: new AbortController().signal,
  ...over,
});
const text = (response) => response.text();

test('the scripted transport receives exactly the consumed request bytes', async () => {
  const seen = [];
  const consumed = [];
  const transport = await scripted(
    (wire) => (seen.push(wire), new Response('ok')),
  );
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

test('a refused permit sends nothing', async () => {
  let calls = 0;
  const transport = await scripted(() => ((calls += 1), new Response('x')));
  await assert.rejects(
    transport.fetchFor(ctx({ consume: () => false }))(URL_OK, post()),
    (error) => error instanceof TransportRefused && error.reason === 'permit',
  );
  assert.equal(calls, 0);
});

test('URL, method and oversize request are refused before the permit and the send', async () => {
  let calls = 0;
  let consumed = 0;
  const transport = await scripted(() => ((calls += 1), new Response('x')));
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

test('a redirect response is refused as a fetch TypeError and never followed', async () => {
  const transport = await scripted(
    () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://elsewhere.invalid/' },
      }),
  );
  await assert.rejects(transport.fetchFor(ctx())(URL_OK, post()), TypeError);
});

test('live sends with redirect error and the caller signal, through the global fetch', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => (
    calls.push([url, init]),
    new Response('ok')
  );
  try {
    const transport = await createTransport({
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

test('a response over maxResponseBytes errors the body and is counted into the guard', async () => {
  const counted = [];
  const transport = await scripted(() => new Response('0123456789'.repeat(2)));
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

test('the header effect id is delivered once, first non-empty header wins, and never delays the body', async () => {
  const ids = [];
  const transport = await scripted(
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

test('a throwing or rejecting effect-id port never reaches the consumer; no header means no call', async () => {
  const withHeader = await scripted(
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
  const bare = await scripted(() => new Response('ok'));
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
  const transport = await scripted(() => ((calls += 1), new Response('x')));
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

test('an unknown kind and invalid bounds throw', async () => {
  await assert.rejects(createTransport({ kind: 'mock', ...bounds }), TypeError);
  await assert.rejects(
    createTransport({
      kind: 'live',
      apiKey: 'k',
      ...bounds,
      maxRequestBytes: 0,
    }),
    TypeError,
  );
  await assert.rejects(
    createTransport({
      kind: 'live',
      apiKey: 'k',
      ...bounds,
      endpointPath: '/other',
    }),
    TypeError,
  );
});

test('kind live never loads the scripted module; kind scripted does', () => {
  const hook = `
    import { registerHooks } from 'node:module';
    const loaded = [];
    registerHooks({ resolve(specifier, context, next) { const r = next(specifier, context); loaded.push(r.url); return r; } });
    const { createTransport } = await import(${JSON.stringify(new URL('../../dist/execution/transport.js', import.meta.url).href)});
    const base = { baseURL: 'https://provider.invalid/api/v1', endpointPath: '/chat/completions', maxRequestBytes: 8, maxResponseBytes: 8, effectIdHeaders: [] };
    await createTransport({ kind: 'live', apiKey: 'k', ...base });
    const afterLive = loaded.some((url) => url.includes('transport-scripted'));
    await createTransport({ kind: 'scripted', script: () => new Response('x'), ...base });
    const afterScripted = loaded.some((url) => url.includes('transport-scripted'));
    console.log(JSON.stringify({ afterLive, afterScripted }));
  `;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', hook], {
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout.trim()), {
    afterLive: false,
    afterScripted: true,
  });
});
