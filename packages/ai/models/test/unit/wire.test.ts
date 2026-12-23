// Specification tests of the wire (MOD-7 to MOD-10), over the real AI SDK adapter and the synthetic provider.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  answer,
  BOUNDS,
  CAPS,
  completion,
  KEY,
  MODEL,
  posts,
  ROUTING,
} from '../fixtures/provider.ts';
import { OpenTelemetry } from '@ai-sdk/otel';
import { context } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { registerTelemetry, tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { createModelServices } from '../../dist/execution/index.js';
import type { StepRequest } from '../../dist/execution/index.js';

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

const LIVE = { kind: 'live', ...BOUNDS, apiKey: KEY } as const;
const invoker = createModelServices({
  transport: LIVE,
  model: MODEL,
  routing: ROUTING,
  caps: CAPS,
}).steps;
const tools: ToolSet = {
  read_record: tool({
    description: 'Read one record.',
    inputSchema: z.strictObject({ id: z.string() }),
  }),
};
const request = (over: object = {}): StepRequest => ({
  instructions: 'Be brief.',
  messages: [{ role: 'user', content: 'hello' }],
  toolChoice: 'auto',
  tools,
  maxOutputTokens: 512,
  abortSignal: new AbortController().signal,
  ...over,
});
const withoutTools = (): StepRequest => {
  const { tools: _omitted, ...rest } = request({ toolChoice: 'none' });
  return rest;
};
const wireBody = z.looseObject({
  model: z.string(),
  provider: z.unknown().optional(),
  max_tokens: z.number(),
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

test('MOD-7: prepareWire returns the exact bytes invoke sends, asks no permit, sends nothing and records no span', async () => {
  answer(() => completion('hello'));
  spans.reset();
  const prepared = await invoker.prepareWire(request());
  const again = await invoker.prepareWire(request());
  assert.equal(posts().length, 0);
  assert.equal(spans.getFinishedSpans().length, 0);
  assert.deepEqual(again.bytes, prepared.bytes);
  assert.equal(prepared.size, prepared.bytes.byteLength);
  assert.equal(
    prepared.sha256,
    createHash('sha256').update(prepared.bytes).digest('hex'),
  );

  const permitted: Uint8Array[] = [];
  await invoker.invoke(request(), {
    deadlineAt: Date.now() + 10_000,
    consume: (bytes) => (permitted.push(bytes), true),
  });
  assert.deepEqual(permitted, [prepared.bytes]);
  assert.deepEqual(posts()[0]?.body, prepared.bytes);
  assert.ok(spans.getFinishedSpans().length > 0, 'telemetry is live');
});

test('MOD-8: the wire carries the configured model, routing and output cap, whatever the messages say', async () => {
  const wire = json(
    (
      await invoker.prepareWire(
        request({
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
      )
    ).bytes,
  );
  assert.equal(wire.model, MODEL);
  assert.deepEqual(wire.provider, ROUTING);
  assert.equal(wire.max_tokens, 77);
});

test('MOD-9: routing that could fall back, collect or retain data, or has no allowlist is refused', () => {
  const unsafe = [
    { allow_fallbacks: true },
    { require_parameters: false },
    { data_collection: 'allow' },
    { zdr: false },
    { only: [] },
    { only: [''] },
  ];
  for (const over of unsafe) {
    assert.throws(
      () =>
        createModelServices({
          transport: LIVE,
          model: MODEL,
          routing: { ...ROUTING, ...over },
          caps: CAPS,
        }),
      TypeError,
      JSON.stringify(over),
    );
  }
});

test('MOD-33: a step invoker offers exactly prepareWire and invoke', () => {
  const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(invoker));
  // `sendOnce` and `invokeNative` are private to the type: nothing outside the service can name them.
  assert.deepEqual(methods.sort(), [
    'constructor',
    'invoke',
    'invokeNative',
    'prepareWire',
    'sendOnce',
  ]);
});

test('MOD-10: tools go as schemas with tool_choice auto; a step without tools sends neither', async () => {
  const withTools = json((await invoker.prepareWire(request())).bytes);
  assert.equal(withTools.tool_choice, 'auto');
  assert.deepEqual(
    (withTools.tools ?? []).map((t) => [t.type, t.function.name]),
    [['function', 'read_record']],
  );
  assert.equal(withTools.tools?.[0]?.function.parameters.type, 'object');

  const without = json((await invoker.prepareWire(withoutTools())).bytes);
  assert.equal('tool_choice' in without, false);
  assert.equal('tools' in without, false);
});
