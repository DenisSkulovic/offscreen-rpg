// What the live client hands to `fetch`, which is replaced: nothing reaches a network.
import assert from 'node:assert/strict';
import { expect, test, vi } from 'vitest';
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

function network() {
  const answered = new Response('ok');
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() => Promise.resolve(answered));
  const sent = () => {
    assert.equal(fetch.mock.calls.length, 1);
    const [url, init] = fetch.mock.calls[0] ?? [];
    return { url, init };
  };
  return { answered, sent };
}

test('MOD-38: the live provider bills as openrouter', () => {
  assert.equal(client.supplier, 'openrouter');
  assert.equal(client.apiKey, 'dummy-key');
});

test('MOD-4 MOD-6: the wire is posted to the endpoint with the request’s headers, the caller’s signal and redirects as errors', async () => {
  const { answered, sent } = network();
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

test('MOD-22 MOD-6: a record is read by GET with the credential in Authorization only', async () => {
  const { answered, sent } = network();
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

test('MOD-46 a live transport sends to the provider even when its settings carry a script', async () => {
  const { answered } = network();
  const script = vi.fn();
  const settings = {
    kind: 'live' as const,
    apiKey: 'dummy-key',
    baseURL: 'https://provider.invalid/api/v1',
    endpointPath: '/chat/completions' as const,
    maxRequestBytes: 64,
    maxResponseBytes: 16,
    effectIdHeaders: [],
    script,
  };

  const response = await new OpenRouterClient(settings).postWire(
    new Uint8Array(),
    new Request('https://elsewhere.invalid/'),
    new AbortController().signal,
  );

  expect(response).toBe(answered);
  expect(script).not.toHaveBeenCalled();
});
