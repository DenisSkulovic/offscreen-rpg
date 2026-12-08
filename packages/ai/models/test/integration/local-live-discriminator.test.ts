// LOCAL-LIVE T02 ephemeral discriminator — not retained in tree after receipt.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function requireOffline(): void {
  const interfaces =
    process.platform === 'linux'
      ? readFileSync('/proc/net/dev', 'utf8')
          .trimEnd()
          .split('\n')
          .slice(2)
          .map((line) => line.split(':')[0]?.trim())
      : [];
  const environmentIsEmpty = Object.keys(process.env).every(
    (key) => key === 'NODE_TEST_CONTEXT' || key === 'NODE_TEST_WORKER_ID',
  );
  if (
    process.platform !== 'linux' ||
    interfaces.length !== 1 ||
    interfaces[0] !== 'lo' ||
    !environmentIsEmpty
  ) {
    throw new Error('DISCRIMINATOR_OFFLINE_REQUIRED');
  }
}
requireOffline();
globalThis.fetch = ((): never => {
  throw new Error('UNEXPECTED_NETWORK');
}) as unknown as typeof fetch;

const { createOpenRouter } = await import('@openrouter/ai-sdk-provider');
const {
  createStepInvoker,
  createTransport,
  costFromMetadata,
  quantityFromUsage,
  tokensFromUsage,
} = await import('../../dist/execution/index.js');
const { streamedCompletion } = await import('./completion-sse.ts');
const { generateText } = await import('ai');

const BASE = 'https://openrouter.invalid/api/v1';
const MODEL = 'openai/gpt-4o-mini';
const ROUTING = {
  only: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
};
const bounds = {
  baseURL: BASE,
  endpointPath: '/chat/completions' as const,
  maxRequestBytes: 64 * 1024,
  maxResponseBytes: 1024 * 1024,
  effectIdHeaders: ['x-generation-id'],
};
type Json = Record<string, unknown>;
const completion = (extra: Json = {}, headers: Record<string, string> = {}) =>
  new Response(
    JSON.stringify({
      id: 'fixture-gen-1',
      object: 'chat.completion',
      created: 1711115037,
      model: MODEL,
      provider: 'OpenAI',
      choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7, cost: 0.000123 },
      ...extra,
    }),
    { status: 200, headers: { 'content-type': 'application/json', ...headers } },
  );

test('max_price with routing', async () => {
  const wires: Uint8Array[] = [];
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    script: async (wire) => {
      wires.push(wire);
      return completion();
    },
  });
  const routingWithPrice = { ...ROUTING, max_price: { prompt: 0.15, completion: 0.6 } };
  const model = createOpenRouter({
    apiKey: 'fixture-only-not-a-real-key',
    baseURL: BASE,
    compatibility: 'strict',
    fetch: transport.fetchFor({
      consume: () => true,
      onEffectId: () => undefined,
      signal: new AbortController().signal,
    }),
  }).chat(MODEL, { provider: routingWithPrice, usage: { include: true } });
  await generateText({ model, prompt: 'hi', maxOutputTokens: 32, maxRetries: 0, abortSignal: AbortSignal.timeout(5000) });
  const body = JSON.parse(Buffer.from(wires[0]!).toString('utf8')) as Json;
  assert.deepEqual(body['provider'], routingWithPrice);
});

test('max_price request zero', async () => {
  const wires: Uint8Array[] = [];
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    script: async (wire) => {
      wires.push(wire);
      return completion();
    },
  });
  const routing = { ...ROUTING, max_price: { prompt: 0.15, completion: 0.6, request: 0 } };
  const model = createOpenRouter({
    apiKey: 'fixture-only-not-a-real-key',
    baseURL: BASE,
    compatibility: 'strict',
    fetch: transport.fetchFor({
      consume: () => true,
      onEffectId: () => undefined,
      signal: new AbortController().signal,
    }),
  }).chat(MODEL, { provider: routing, usage: { include: true } });
  await generateText({ model, prompt: 'hi', maxOutputTokens: 32, maxRetries: 0, abortSignal: AbortSignal.timeout(5000) });
  assert.equal(((JSON.parse(Buffer.from(wires[0]!).toString('utf8')) as Json)['provider'] as Json)['max_price']?.['request'], 0);
});

test('conflicting header and metadata ids', async () => {
  const ids: string[] = [];
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    script: async () =>
      streamedCompletion(completion({}, { 'x-generation-id': 'header-id' })),
  });
  const invoker = createStepInvoker({
    transport,
    model: MODEL,
    routing: ROUTING,
    caps: { events: 8192, textUnits: 16384, metadataBytes: 524288, rawBytes: 2097152 },
  });
  await invoker.invokeNative(
    {
      instructions: 'Be brief.',
      messages: [{ role: 'user', content: 'hello' }],
      toolChoice: 'auto',
      maxOutputTokens: 512,
      abortSignal: new AbortController().signal,
    },
    { consume: () => true, onEffectId: (id) => void ids.push(id) },
  );
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(ids, ['header-id', 'fixture-gen-1']);
});

test('truncated stream', async () => {
  const chunk = (delta: Json, finish: string | null) =>
    `data: ${JSON.stringify({ object: 'chat.completion.chunk', id: 'fixture-gen-1', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    script: async () =>
      new Response(
        [chunk({ role: 'assistant', content: 'hi' }, null), chunk({}, 'stop'), 'data: [DONE]\n\n'].join(''),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  });
  const invoker = createStepInvoker({
    transport,
    model: MODEL,
    routing: ROUTING,
    caps: { events: 8192, textUnits: 16384, metadataBytes: 524288, rawBytes: 2097152 },
  });
  const result = await invoker.invokeNative(
    {
      instructions: 'Be brief.',
      messages: [{ role: 'user', content: 'hello' }],
      toolChoice: 'auto',
      maxOutputTokens: 512,
      abortSignal: new AbortController().signal,
    },
    { consume: () => true, onEffectId: () => undefined },
  );
  assert.equal(result.kind, 'ok');
  if (result.kind === 'ok') {
    assert.deepEqual(result.cost, { state: 'absent' });
    assert.deepEqual(result.quantity, { state: 'absent' });
  }
});

test('prepareWire max_price', async () => {
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    script: async () => completion(),
  });
  const routing = { ...ROUTING, max_price: { prompt: 0.15, completion: 0.6, request: 0 } };
  const invoker = createStepInvoker({
    transport,
    model: MODEL,
    routing,
    caps: { events: 8192, textUnits: 16384, metadataBytes: 524288, rawBytes: 2097152 },
  });
  const prepared = await invoker.prepareWire({
    instructions: 'Be brief.',
    messages: [{ role: 'user', content: 'hello' }],
    toolChoice: 'auto',
    maxOutputTokens: 512,
    abortSignal: new AbortController().signal,
  });
  assert.deepEqual((JSON.parse(Buffer.from(prepared.bytes).toString('utf8')) as Json)['provider'], routing);
});

test('reviver source lexeme', () => {
  let seen: string | undefined;
  JSON.parse('{"total_cost":0.000123450}', (_k, v, ctx) => {
    if (_k === 'total_cost') seen = (ctx as { source?: string }).source;
    return v;
  });
  assert.equal(seen, '0.000123450');
});