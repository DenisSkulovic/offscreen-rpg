// Specification tests of the wire (MOD-7 to MOD-11), over the real AI SDK adapter and the synthetic provider.
import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import {
  answer,
  CAPS,
  completion,
  KEY,
  MODEL,
  posts,
  ROUTING,
} from '../../../test/fixtures/provider.js';
import {
  finalRequest,
  providerClient,
  stalledStream,
  stepRequest,
} from '../../../test/fixtures/step.js';
import { OpenTelemetry } from '@ai-sdk/otel';
import { context } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { Output, registerTelemetry } from 'ai';
import { z } from 'zod';
import { ProviderModelClient } from './provider-model.client.js';
import { StreamGuardState } from './stream-guard.state.js';
import type { StepContext, StepRequest } from './step.types.js';

// As in production, where the Worker's tracing registers a context manager.
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
const spans = new InMemorySpanExporter();
registerTelemetry(
  new OpenTelemetry({
    tracer: new BasicTracerProvider({
      spanProcessors: [new SimpleSpanProcessor(spans)],
    }).getTracer('models-spec'),
  }),
);

const client = providerClient();
const ports = (
  over: Partial<StepContext> = {},
): Pick<StepContext, 'consume' | 'onEffectId'> => ({
  consume: () => true,
  onEffectId: () => undefined,
  ...over,
});

/** Opens one stream and reads it whole, with what it reported beside its parts. */
async function streamed(request: StepRequest, over: Partial<StepContext> = {}) {
  const errors: unknown[] = [];
  const steps: string[] = [];
  const reader = client.openStream(
    request,
    ports(over),
    new StreamGuardState(CAPS),
    {
      onStepEnd: (step) => void steps.push(step.text),
      onError: (error) => void errors.push(error),
    },
  );
  const parts: string[] = [];
  for (;;) {
    const next = await reader.read();
    if (next.done) {
      break;
    }
    parts.push(next.value.type);
  }
  return { parts, errors, steps };
}

const capture = (request: StepRequest) =>
  client.captureWire(request, new StreamGuardState(CAPS));

const wireBody = z.looseObject({
  model: z.string(),
  provider: z.unknown().optional(),
  usage: z.unknown().optional(),
  stream: z.unknown(),
  max_tokens: z.number(),
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
  response_format: z.object({ type: z.string() }).loose().optional(),
  tool_choice: z.unknown().optional(),
  tools: z
    .array(
      z.object({
        type: z.string(),
        function: z.object({
          name: z.string(),
          parameters: z.object({ type: z.string() }),
        }),
      }),
    )
    .optional(),
});
const json = (bytes: Uint8Array) =>
  wireBody.parse(JSON.parse(Buffer.from(bytes).toString('utf8')));

test('MOD-7 MOD-47 MOD-48: the captured wire is the exact bytes a send carries, with no send, no permit and no span', async () => {
  answer(() => completion('hello'));
  spans.reset();
  const captured = await capture(stepRequest());
  const again = await capture(stepRequest());
  assert.equal(posts().length, 0);
  assert.equal(spans.getFinishedSpans().length, 0);
  assert.deepEqual(again, captured);

  const permitted: Uint8Array[] = [];
  await streamed(stepRequest(), {
    consume: (bytes) => (permitted.push(bytes), true),
  });
  assert.deepEqual(permitted, [captured]);
  assert.deepEqual(posts()[0]?.body, captured);
  assert.ok(spans.getFinishedSpans().length > 0, 'telemetry is live');
});

test('MOD-8 MOD-49: the wire carries the configured model, routing and output cap, whatever the messages say', async () => {
  const wire = json(
    await capture(
      stepRequest({
        maxOutputTokens: 77,
        messages: [
          {
            role: 'user',
            content: 'hello',
            providerOptions: {
              openrouter: {
                model: 'other/model',
                provider: { allow_fallbacks: true },
              },
            },
          },
        ],
      }),
    ),
  );
  assert.equal(wire.model, MODEL);
  assert.deepEqual(wire.provider, ROUTING);
  assert.equal(wire.max_tokens, 77);
  assert.equal(wire.stream, true);
  assert.deepEqual(wire.usage, { include: true });
});

test('MOD-8 MOD-77: the instructions and then the messages are sent in order, without the credential', async () => {
  const bytes = await capture(
    stepRequest({
      messages: [
        { role: 'user', content: 'one' },
        { role: 'assistant', content: 'two' },
      ],
    }),
  );
  assert.deepEqual(
    json(bytes).messages.map((message) => message.role),
    ['system', 'user', 'assistant'],
  );
  assert.deepEqual(json(bytes).messages[0]?.content, [
    { type: 'text', text: 'Be brief.' },
  ]);
  assert.equal(Buffer.from(bytes).toString().includes(KEY), false);
});

test('MOD-10 MOD-50: tools go as schemas with tool_choice auto; a step without tools sends neither', async () => {
  const withTools = json(await capture(stepRequest()));
  assert.equal(withTools.tool_choice, 'auto');
  assert.deepEqual(
    (withTools.tools ?? []).map((t) => [t.type, t.function.name]),
    [
      ['function', 'read_record'],
      ['function', 'write_note'],
    ],
  );
  assert.equal(withTools.tools?.[0]?.function.parameters.type, 'object');

  const without = json(await capture(finalRequest()));
  assert.equal('tool_choice' in without, false);
  assert.equal('tools' in without, false);
});

test('MOD-12: an output specification asks the provider for that shape', async () => {
  const output = Output.object({
    schema: z.strictObject({ label: z.string() }),
  });
  assert.equal(
    json(await capture(finalRequest({ output }))).response_format?.type,
    'json_schema',
  );
  assert.equal(json(await capture(finalRequest())).response_format, undefined);
});

test('MOD-12 MOD-32: the stream reports its parts in order and the one finished step', async () => {
  answer(() => completion('hello'));
  const { parts, errors, steps } = await streamed(stepRequest());
  assert.deepEqual(
    parts.filter((type) => type.startsWith('text')),
    ['text-start', 'text-delta', 'text-end'],
  );
  assert.deepEqual(steps, ['hello']);
  assert.deepEqual(errors, []);
});

test('MOD-11: a retryable failure is sent once and reported to the error hook, nowhere else', async () => {
  const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
    (level) => vi.spyOn(console, level).mockImplementation(() => undefined),
  );
  answer(() => new Response('{"error":{"message":"x"}}', { status: 503 }));
  const { errors } = await streamed(stepRequest());
  assert.equal(errors.length, 1);
  assert.equal(posts().length, 1);
  for (const method of logged) {
    assert.equal(method.mock.calls.length, 0);
  }
});

test('MOD-16: an abort of the request’s signal ends the send', async () => {
  answer(() => completion('hello'));
  const { errors } = await streamed(
    stepRequest({ abortSignal: AbortSignal.abort() }),
  );
  assert.equal(posts().length, 0);
  assert.deepEqual(errors, []);
});

test('MOD-30: the stall bound given with the stream ends a stream that stops answering', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  answer(() => stalledStream());
  const reader = client.openStream(
    stepRequest(),
    ports(),
    new StreamGuardState(CAPS),
    { timeout: { chunkMs: 500 }, onError: () => undefined },
  );
  const seen: string[] = [];
  const reading = (async () => {
    for (;;) {
      const next = await reader.read();
      if (next.done) {
        return 'ended';
      }
      seen.push(next.value.type);
    }
  })().catch(() => 'failed');
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  for (let turn = 0; turn < 20; turn += 1) {
    await tick();
  }
  vi.advanceTimersByTime(500);
  await reading;
  assert.ok(seen.includes('text-delta'));
});

test('MOD-7: a request that cannot be serialized gives the SDK’s own error', async () => {
  await assert.rejects(
    capture(stepRequest({ messages: [] })),
    (error) => error instanceof Error && error.name !== 'Error',
  );
});

/** A client over a transport whose one send fails with `failure`. */
const failingWith = (failure: unknown) =>
  new ProviderModelClient(
    {
      providerSettings: () => ({ baseURL: 'https://x.invalid', apiKey: 'k' }),
      fetchFor: () => async () => {
        await Promise.resolve();
        throw failure;
      },
    },
    MODEL,
    ROUTING,
  );

test('MOD-7: a send that captured nothing gives the failure itself, or says so with what failed as its cause', async () => {
  const failure = new RangeError('no bytes');
  await assert.rejects(
    failingWith(failure).captureWire(stepRequest(), new StreamGuardState(CAPS)),
    (error) => error === failure,
  );
  const thrown = { why: 'not an Error' };
  await assert.rejects(
    failingWith(thrown).captureWire(stepRequest(), new StreamGuardState(CAPS)),
    (error) =>
      error instanceof Error &&
      error.message === 'wire not captured' &&
      error.cause === thrown,
  );
  await assert.rejects(
    capture(stepRequest({ abortSignal: AbortSignal.abort() })),
    { message: 'wire not captured' },
  );
});

test('MOD-9: routing that could fall back is refused when the client is made', () => {
  assert.throws(
    () =>
      new ProviderModelClient(
        {
          providerSettings: () => ({ baseURL: 'u', apiKey: 'k' }),
          fetchFor: () => () => Promise.resolve(new Response()),
        },
        MODEL,
        { ...ROUTING, allow_fallbacks: true },
      ),
    TypeError,
  );
});
