// What the live client hands to `fetch`, which is replaced: nothing reaches a network.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { OpenRouterClient } from './openrouter.client.js';

const client = new OpenRouterClient({
  kind: 'live',
  apiKey: 'dummy-key',
  baseURL: 'https://provider.invalid/api/v1/',
  endpointPath: '/chat/completions',
  maxRequestBytes: 64,
  maxResponseBytes: 16,
  effectIdHeaders: [],
});

function network(context: TestContext) {
  const answered = new Response('ok');
  const fetch = context.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(answered),
  );
  const sent = () => {
    assert.equal(fetch.mock.callCount(), 1);
    const [url, init] = fetch.mock.calls[0]?.arguments ?? [];
    return { url, init };
  };
  return { answered, sent };
}

test('MOD-38: the live provider bills as openrouter', () => {
  assert.equal(client.supplier, 'openrouter');
  assert.equal(client.apiKey, 'dummy-key');
});

test('MOD-4 MOD-6: the wire is posted to the endpoint with the request’s headers, the caller’s signal and redirects as errors', async (context) => {
  const { answered, sent } = network(context);
  const wire = new Uint8Array([123, 125]);
  const request = new Request('https://elsewhere.invalid/', {
    headers: { authorization: 'Bearer dummy-key' },
  });
  const signal = new AbortController().signal;
  assert.equal(await client.postWire(wire, request, signal), answered);
  const { url, init } = sent();
  assert.equal(url, 'https://provider.invalid/api/v1/chat/completions');
  assert.equal(init?.method, 'POST');
  assert.equal(init.body, wire);
  assert.equal(init.headers, request.headers);
  assert.equal(init.redirect, 'error');
  assert.equal(init.signal, signal);
});

test('MOD-22 MOD-6: a record is read by GET with the credential in Authorization only', async (context) => {
  const { answered, sent } = network(context);
  const signal = new AbortController().signal;
  assert.equal(await client.readGeneration('gen a&b', signal), answered);
  const { url, init } = sent();
  assert.ok(url instanceof URL);
  assert.equal(
    url.href,
    'https://provider.invalid/api/v1/generation?id=gen+a%26b',
  );
  assert.deepEqual(init, {
    method: 'GET',
    headers: { authorization: 'Bearer dummy-key' },
    redirect: 'error',
    signal,
  });
});
