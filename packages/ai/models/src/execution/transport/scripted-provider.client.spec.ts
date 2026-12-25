import { expect, test, vi } from 'vitest';
import { ScriptedProviderClient } from './scripted-provider.client.js';
import type { ScriptedTransportConfig } from './transport.types.js';

const WIRE = new Uint8Array([1, 2]);
const REQUEST = new Request('https://provider.invalid/');
const NEVER = new AbortController().signal;

function makeConfig(
  changes: Partial<ScriptedTransportConfig> = {},
): ScriptedTransportConfig {
  return {
    kind: 'scripted',
    baseURL: 'https://provider.invalid/api/v1',
    endpointPath: '/chat/completions',
    maxRequestBytes: 64,
    maxResponseBytes: 16,
    effectIdHeaders: [],
    script: () => new Response('ok'),
    ...changes,
  };
}

test('MOD-38 a scripted provider bills as scripted', () => {
  const client = new ScriptedProviderClient(makeConfig());

  expect(client.supplier).toBe('scripted');
});

test('MOD-152 a scripted provider holds no credential', () => {
  const client = new ScriptedProviderClient(makeConfig());

  expect(client.apiKey).toBe('scripted-not-a-key');
});

test('MOD-45 the script is given the bytes, and its response is the answer', async () => {
  const answered = new Response('ok');
  const script = vi.fn(() => answered);
  const client = new ScriptedProviderClient(makeConfig({ script }));

  const response = await client.postWire(WIRE, REQUEST, NEVER);

  expect(response).toBe(answered);
  expect(script.mock.calls).toStrictEqual([[WIRE]]);
});

test('MOD-146 a script that is no function is refused', () => {
  const config = Object.assign(makeConfig(), { script: 'x' });

  expect(() => {
    Reflect.construct(ScriptedProviderClient, [config]);
  }).toThrow(new TypeError('scripted transport needs a script function'));
});

test('MOD-45 a script that answers no Response fails the send', async () => {
  const config = Object.assign(makeConfig(), { script: () => ({}) });
  const client = new ScriptedProviderClient(config);

  const sending = client.postWire(WIRE, REQUEST, NEVER);

  await expect(sending).rejects.toThrow(
    new TypeError('script must return a Response'),
  );
});

test('MOD-16 an aborted send never runs the script', async () => {
  const script = vi.fn(() => new Response('ok'));
  const client = new ScriptedProviderClient(makeConfig({ script }));

  const sending = client.postWire(WIRE, REQUEST, AbortSignal.abort());

  await expect(sending).rejects.toMatchObject({ name: 'AbortError' });
  expect(script).not.toHaveBeenCalled();
});

test("MOD-22 a record is the script's, asked with the id and the signal", async () => {
  const answered = new Response('{}');
  const generation = vi.fn(() => answered);
  const client = new ScriptedProviderClient(makeConfig({ generation }));

  const response = await client.findGeneration('gen-1', NEVER);

  expect(response).toBe(answered);
  expect(generation.mock.calls).toStrictEqual([['gen-1', NEVER]]);
});

test('MOD-133 without a record script there is no provider to ask', async () => {
  const client = new ScriptedProviderClient(makeConfig());

  const response = await client.findGeneration('gen-1', NEVER);

  expect(response).toBeUndefined();
});

test('MOD-152 neither the send nor the record read reaches a network', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  const client = new ScriptedProviderClient(
    makeConfig({ generation: () => new Response('{}') }),
  );

  const responses = [
    await client.postWire(WIRE, REQUEST, NEVER),
    await client.findGeneration('gen-1', NEVER),
  ];

  expect(responses).toHaveLength(2);
  expect(fetch).not.toHaveBeenCalled();
});
