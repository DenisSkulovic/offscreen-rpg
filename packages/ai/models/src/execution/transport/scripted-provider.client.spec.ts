import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ScriptedProviderClient } from './scripted-provider.client.js';
import type { ScriptedTransportConfig } from './transport.types.js';

const bounds = {
  baseURL: 'https://provider.invalid/api/v1',
  endpointPath: '/chat/completions',
  maxRequestBytes: 64,
  maxResponseBytes: 16,
  effectIdHeaders: [],
} as const;
const client = (over: Partial<ScriptedTransportConfig> = {}) =>
  new ScriptedProviderClient({
    ...bounds,
    kind: 'scripted',
    script: () => new Response('ok'),
    ...over,
  });
const wire = new Uint8Array([1, 2]);
const request = new Request('https://provider.invalid/');
const live = () => new AbortController().signal;

test('MOD-38 MOD-6: the scripted provider bills as scripted and holds no credential', () => {
  assert.equal(client().supplier, 'scripted');
  assert.equal(client().apiKey, 'scripted-not-a-key');
});

test('MOD-6 MOD-45: the script is given exactly the bytes and its Response is the answer', async () => {
  const seen: Uint8Array[] = [];
  const answered = new Response('ok');
  const scripted = client({
    script: (bytes) => (seen.push(bytes), answered),
  });
  assert.equal(await scripted.postWire(wire, request, live()), answered);
  assert.deepEqual(seen, [wire]);
});

test('MOD-6: a scripted transport needs a script function that returns a Response', async () => {
  assert.throws(
    () => Reflect.construct(ScriptedProviderClient, [{ script: 'x' }]),
    TypeError,
  );
  const bad: unknown = () => ({});
  const scripted: unknown = Reflect.construct(ScriptedProviderClient, [
    { script: bad },
  ]);
  assert.ok(scripted instanceof ScriptedProviderClient);
  await assert.rejects(scripted.postWire(wire, request, live()), {
    name: 'TypeError',
    message: /Response/u,
  });
});

test('MOD-16: an aborted send never runs the script', async () => {
  let ran = 0;
  const scripted = client({ script: () => ((ran += 1), new Response('x')) });
  await assert.rejects(scripted.postWire(wire, request, AbortSignal.abort()), {
    name: 'AbortError',
  });
  assert.equal(ran, 0);
});

test('MOD-22: the record is the script’s, asked with the id and signal, or there is no provider to ask', async () => {
  const signal = live();
  const asked: unknown[] = [];
  const answered = new Response('{}');
  const scripted = client({
    generation: (...args) => (asked.push(args), answered),
  });
  assert.equal(await scripted.readGeneration('gen-1', signal), answered);
  assert.deepEqual(asked, [['gen-1', signal]]);
  assert.equal(client().readGeneration('gen-1', signal), undefined);
});
