import { expect, test, vi } from 'vitest';
import { OpenRouterClient } from './openrouter.client.js';

const CONFIG = {
  kind: 'live',
  apiKey: 'dummy-key',
  baseURL: 'https://provider.invalid/api/v1/',
  endpointPath: '/chat/completions',
  maxRequestBytes: 64,
  maxResponseBytes: 16,
  effectIdHeaders: [],
} as const;
const WIRE = new Uint8Array([123, 125]);
const NEVER = new AbortController().signal;

/** The client over a `fetch` that is replaced: nothing reaches a network. */
function setup(changes: object = {}) {
  const answered = new Response('ok');
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(answered);
  return {
    openRouterClient: new OpenRouterClient({ ...CONFIG, ...changes }),
    answered,
    fetch,
  };
}

test('MOD-38 a live provider bills as openrouter', () => {
  const { openRouterClient } = setup();

  expect(openRouterClient.supplier).toBe('openrouter');
});

test('MOD-6 the credential of the provider is the configured one', () => {
  const { openRouterClient } = setup();

  expect(openRouterClient.apiKey).toBe('dummy-key');
});

test("MOD-2 MOD-4 MOD-44 the wire is posted once to the endpoint, with the request's headers, the signal and redirects as errors", async () => {
  const { openRouterClient, answered, fetch } = setup();
  const request = new Request('https://elsewhere.invalid/', {
    headers: { authorization: 'Bearer dummy-key' },
  });

  const response = await openRouterClient.postWire(WIRE, request, NEVER);

  expect(response).toBe(answered);
  expect(fetch.mock.calls).toStrictEqual([
    [
      'https://provider.invalid/api/v1/chat/completions',
      {
        method: 'POST',
        headers: request.headers,
        body: WIRE,
        redirect: 'error',
        signal: NEVER,
      },
    ],
  ]);
  expect(fetch.mock.calls[0]?.[1]?.headers).toBe(request.headers);
});

test('MOD-4 MOD-6 MOD-22 a record is read by GET, with the credential in Authorization only and redirects as errors', async () => {
  const { openRouterClient, answered, fetch } = setup();

  const response = await openRouterClient.findGeneration('gen a&b', NEVER);

  expect(response).toBe(answered);
  expect(fetch.mock.calls).toStrictEqual([
    [
      new URL('https://provider.invalid/api/v1/generation?id=gen+a%26b'),
      {
        method: 'GET',
        headers: { authorization: 'Bearer dummy-key' },
        redirect: 'error',
        signal: NEVER,
      },
    ],
  ]);
});

test('MOD-133 a record the provider does not have is its own answer, not an error', async () => {
  const { openRouterClient, fetch } = setup();
  const missing = new Response('{}', { status: 404 });
  fetch.mockResolvedValue(missing);

  const response = await openRouterClient.findGeneration('gen-1', NEVER);

  expect(response).toBe(missing);
});

test('MOD-46 a live transport sends to the provider even when its settings carry a script', async () => {
  const script = vi.fn();
  const { openRouterClient, answered } = setup({ script });

  const response = await openRouterClient.postWire(
    WIRE,
    new Request('https://elsewhere.invalid/'),
    NEVER,
  );

  expect(response).toBe(answered);
  expect(script).not.toHaveBeenCalled();
});
