import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import {
  createModelServices,
  type InvokeContext,
  type LiveTransportConfig,
  type ModelServicesConfig,
  type ScriptedTransportConfig,
  type StepRequest,
  type TransportBounds,
  type WireScript,
} from '@offscreen/models/execution';
import { z } from 'zod';

// The factory is wiring, so it has no spec beside it: what it connects is proven through the built
// package, over a scripted transport.

const bounds: TransportBounds = {
  baseURL: 'https://provider.invalid/api/v1',
  endpointPath: '/chat/completions',
  maxRequestBytes: 64 * 1024,
  maxResponseBytes: 1024 * 1024,
  effectIdHeaders: ['x-generation-id'],
};
const routing = {
  only: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
};
const caps = {
  events: 64,
  textUnits: 64,
  metadataBytes: 4096,
  rawBytes: 8192,
};
const request = (): StepRequest => ({
  instructions: 'Be brief.',
  messages: [{ role: 'user', content: 'hello' }],
  toolChoice: 'none',
  maxOutputTokens: 5,
  abortSignal: new AbortController().signal,
});
const context = (): InvokeContext => ({
  deadlineAt: Date.now() + 100_000,
  consume: () => true,
});
const live: LiveTransportConfig = { kind: 'live', apiKey: 'k', ...bounds };
const frame = (delta: { content: string }, finish: 'stop' | null) =>
  `data: ${JSON.stringify({ id: 'gen-1', model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const sse = (body: ConstructorParameters<typeof Response>[0]) =>
  new Response(body, { headers: { 'content-type': 'text/event-stream' } });
const hello = () =>
  sse(`${frame({ content: 'hello' }, 'stop')}data: [DONE]\n\n`);
/** One frame, then silence. */
const stalled = () =>
  sse(
    new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(frame({ content: 'par' }, null)),
        );
      },
      pull() {
        return new Promise(() => undefined);
      },
    }),
  );
const scripted = (script: WireScript): ScriptedTransportConfig => ({
  kind: 'scripted',
  script,
  ...bounds,
});
const create = (over: Partial<ModelServicesConfig> = {}) =>
  createModelServices({
    transport: scripted(hello),
    model: 'openai/gpt-4o-mini',
    routing,
    caps,
    ...over,
  });
const wireSchema = z.looseObject({ model: z.string(), provider: z.unknown() });
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('MOD-1 MOD-9: an unknown kind, invalid bounds or routing that may fall back throw', () => {
  assert.doesNotThrow(() => create({ transport: live }));
  for (const over of [
    { transport: Object.assign({ ...live }, { kind: 'mock' }) },
    { transport: { ...live, maxRequestBytes: 0 } },
    { transport: Object.assign({ ...live }, { endpointPath: '/other' }) },
    { transport: { ...live, baseURL: 'file:///x' } },
    { routing: { ...routing, allow_fallbacks: true } },
  ]) {
    assert.throws(() => create(over), TypeError);
  }
});

test('MOD-38: a live transport reports supplier openrouter and a scripted one scripted, whatever the base URL', () => {
  const other = create({
    transport: { ...live, baseURL: 'https://other.invalid/api/v1' },
  });
  const script = create({
    transport: {
      ...scripted(hello),
      baseURL: 'https://openrouter.ai/api/v1',
    },
  });
  assert.equal(other.charges.supplier, 'openrouter');
  assert.equal(script.charges.supplier, 'scripted');
});

test('MOD-6 MOD-8 MOD-78: a step is sent through the configured transport with the configured model and routing', async () => {
  const sent: z.infer<typeof wireSchema>[] = [];
  const { steps } = create({
    model: 'some/model',
    transport: scripted((wire) => {
      sent.push(wireSchema.parse(JSON.parse(Buffer.from(wire).toString())));
      return hello();
    }),
  });
  const outcome = await steps.invoke(request(), context());
  assert.ok(outcome.result.kind === 'answer');
  assert.equal(outcome.result.text, 'hello');
  assert.equal(sent.length, 1);
  const [wire] = sent;
  assert.ok(wire);
  assert.equal(wire.model, 'some/model');
  assert.deepEqual(wire.provider, routing);
});

test('MOD-22 MOD-78: the records are read over the same transport', async () => {
  const { charges } = create({
    transport: {
      ...scripted(hello),
      generation: () => new Response('{}', { status: 418 }),
    },
  });
  const answer = await charges.readCharge(
    { effectId: 'g', model: 'm', host: null },
    new AbortController().signal,
  );
  assert.deepEqual(answer, { kind: 'unavailable', reason: 'http-418' });
});

test('MOD-29: the configured caps hold the stream', async () => {
  const { steps } = create({ caps: { ...caps, textUnits: 4 } });
  const outcome = await steps.invoke(request(), context());
  assert.notEqual(outcome.result.kind, 'answer');
});

test('MOD-30: the configured stall bound goes to the stream', async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'Date'],
    now: 1_000_000,
  });
  onTestFinished(() => void vi.useRealTimers());
  const { steps } = create({
    timeout: { chunkMs: 500 },
    transport: scripted(stalled),
  });
  let done = false;
  const pending = steps.invoke(request(), context()).then((outcome) => {
    done = true;
    return outcome;
  });
  const settle = async () => {
    for (let turn = 0; turn < 20; turn += 1) {
      await tick();
    }
  };
  await settle();
  vi.advanceTimersByTime(499);
  await settle();
  assert.equal(done, false);
  vi.advanceTimersByTime(1);
  await settle();
  assert.equal(done, true);
  assert.notEqual((await pending).result.kind, 'answer');
});
