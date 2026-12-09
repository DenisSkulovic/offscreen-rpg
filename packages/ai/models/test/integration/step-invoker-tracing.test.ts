// OBS-02 T03: synthetic native AI SDK capture at the real Models seam; offline, provider-free.
// Run only through `pnpm test:step-invoker-tracing` (same isolation as `test:step-invoker`).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type {
  LanguageModelV4,
  LanguageModelV4Middleware,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import type { ModelMessage, OutputInterface, ToolSet } from 'ai';
import type { LaneNativeRequest } from '../../dist/execution/execute-generation.js';
import type { StreamGuardCaps } from '../../dist/execution/stream-guard.js';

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
    throw new Error('STEP_INVOKER_OFFLINE_REQUIRED');
  }
}
requireOffline();

let unexpectedNetworkAttempts = 0;
globalThis.fetch = ((): never => {
  unexpectedNetworkAttempts += 1;
  throw new Error('UNEXPECTED_NETWORK');
}) as unknown as typeof fetch;

import { context, SpanStatusCode } from '@opentelemetry/api';
import { OpenTelemetry } from '@ai-sdk/otel';
import { enrichSpanWithOpenInference } from '@arizeai/openinference-vercel';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
  type ReadableSpan,
} from '@opentelemetry/sdk-trace-base';
const contextManager = new AsyncLocalStorageContextManager();
contextManager.enable();
context.setGlobalContextManager(contextManager);

const spanExporter = new InMemorySpanExporter();
const tracerProvider = new BasicTracerProvider({
  spanProcessors: [new SimpleSpanProcessor(spanExporter)],
});
const fixtureTracer = tracerProvider.getTracer('offscreen-agent-fixture');

const { registerTelemetry, tool, wrapLanguageModel } = await import('ai');
const { z } = await import('zod');
const { createStepInvoker, createTransport, invokeStepOnModel } =
  await import('../../dist/execution/index.js');

registerTelemetry(
  new OpenTelemetry({
    tracer: fixtureTracer,
    enrichSpan: enrichSpanWithOpenInference,
    usage: true,
    providerMetadata: false,
    toolChoice: true,
    schema: true,
    runtimeContext: true,
  }),
);

const REASONING_TEXT_MARKER = 'OBS02-SENTINEL-REASONING-TEXT-aa11';
const REASONING_META_MARKER = 'OBS02-SENTINEL-REASONING-META-7f3a';
const FINISH_META_MARKER = 'OBS02-SENTINEL-FINISH-META-b2c9';
const ALL_MARKERS = [
  REASONING_TEXT_MARKER,
  REASONING_META_MARKER,
  FINISH_META_MARKER,
] as const;

const CAPS: StreamGuardCaps = {
  events: 8192,
  textUnits: 16384,
  metadataBytes: 512 * 1024,
  rawBytes: 2 * 1024 * 1024,
};
const ROUTING = {
  only: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
};
const MODEL = 'openai/gpt-4o-mini';
const BASE = 'https://openrouter.invalid/api/v1';
const bounds = {
  baseURL: BASE,
  endpointPath: '/chat/completions' as const,
  maxRequestBytes: 64 * 1024,
  maxResponseBytes: 1024 * 1024,
  effectIdHeaders: ['x-generation-id'],
};
const USAGE = {
  inputTokens: { total: 4, noCache: 4, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 3, text: 2, reasoning: 1 },
  raw: { prompt_tokens: 4, completion_tokens: 3 },
};

const tools = (): ToolSet => ({
  read_record: tool({
    description: 'Read one record.',
    inputSchema: z.strictObject({ id: z.string() }),
  }),
});

const stepRequest = (
  over: Partial<LaneNativeRequest<ModelMessage, ToolSet, OutputInterface>> = {},
) => ({
  instructions: 'Be brief.',
  messages: [{ role: 'user' as const, content: 'hello' }],
  toolChoice: 'auto' as const,
  maxOutputTokens: 512,
  abortSignal: new AbortController().signal,
  ...over,
});

const ctx = () => ({
  consume: () => true,
  onEffectId: () => undefined,
});

function fixtureParts(): LanguageModelV4StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'reasoning-start', id: 'r' },
    {
      type: 'reasoning-delta',
      id: 'r',
      delta: REASONING_TEXT_MARKER,
      providerMetadata: {
        fixture: { sentinel: REASONING_META_MARKER },
      },
    },
    { type: 'reasoning-end', id: 'r' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', delta: 'visible answer' },
    { type: 'text-end', id: 't' },
    { type: 'tool-input-start', id: 'c1', toolName: 'read_record' },
    { type: 'tool-input-delta', id: 'c1', delta: '{"id":"rec-a"}' },
    { type: 'tool-input-end', id: 'c1' },
    {
      type: 'tool-call',
      toolCallId: 'c1',
      toolName: 'read_record',
      input: '{"id":"rec-a"}',
    },
    {
      type: 'finish',
      finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
      usage: USAGE,
      providerMetadata: { fixture: { sentinel: FINISH_META_MARKER } },
    },
  ];
}

function syntheticModel(parts: LanguageModelV4StreamPart[]) {
  const counts = { doStream: 0 };
  const model: LanguageModelV4 = {
    specificationVersion: 'v4',
    provider: 'fixture',
    modelId: 'fixture-v4',
    supportedUrls: {},
    async doGenerate() {
      throw new Error('GENERATE_NOT_EXPECTED');
    },
    async doStream() {
      counts.doStream += 1;
      return {
        stream: new ReadableStream<LanguageModelV4StreamPart>({
          start(controller) {
            for (const part of parts) {
              controller.enqueue(part);
            }
            controller.close();
          },
        }),
      };
    },
  };
  return { model, counts, parts };
}

function dropReasoningMiddleware(): LanguageModelV4Middleware {
  return {
    specificationVersion: 'v4',
    async wrapStream({ doStream }) {
      const result = await doStream();
      const filtered = new TransformStream<
        LanguageModelV4StreamPart,
        LanguageModelV4StreamPart
      >({
        transform(part, controller) {
          if (part.type.startsWith('reasoning-')) {
            return;
          }
          controller.enqueue(part);
        },
      });
      return { ...result, stream: result.stream.pipeThrough(filtered) };
    },
  };
}

function serializeTraceState(
  traceState: ReturnType<ReadableSpan['spanContext']>['traceState'],
): string | undefined {
  if (traceState === undefined) {
    return undefined;
  }
  try {
    const serialized = traceState.serialize();
    return serialized.length > 0 ? serialized : undefined;
  } catch {
    return '(unreadable)';
  }
}

function serializedSpanSurfaces(spans: ReadableSpan[]): string {
  return spans
    .map((span) => {
      const scope = span.instrumentationScope as {
        name: string;
        version?: string;
        schemaUrl?: string;
        attributes?: Readonly<Record<string, unknown>>;
        droppedAttributesCount?: number;
      };
      const spanContext = span.spanContext();
      return JSON.stringify({
        name: span.name,
        kind: span.kind,
        attributes: span.attributes,
        resource: span.resource.attributes,
        scope: {
          name: scope.name,
          version: scope.version,
          schemaUrl: scope.schemaUrl,
          attributes: scope.attributes,
          droppedAttributesCount: scope.droppedAttributesCount,
        },
        spanContext: {
          traceId: spanContext.traceId,
          spanId: spanContext.spanId,
          traceFlags: spanContext.traceFlags,
          isRemote: spanContext.isRemote,
          traceState: serializeTraceState(spanContext.traceState),
        },
        parentSpanContext:
          span.parentSpanContext === undefined
            ? undefined
            : {
                traceId: span.parentSpanContext.traceId,
                spanId: span.parentSpanContext.spanId,
                traceFlags: span.parentSpanContext.traceFlags,
                isRemote: span.parentSpanContext.isRemote,
                traceState: serializeTraceState(
                  span.parentSpanContext.traceState,
                ),
              },
        status: span.status,
        events: span.events,
        links: span.links,
      });
    })
    .join('\n');
}

function assertNoMarkers(spans: ReadableSpan[], label: string): void {
  const blob = serializedSpanSurfaces(spans);
  for (const marker of ALL_MARKERS) {
    assert.equal(
      blob.includes(marker),
      false,
      `${label}: marker leaked onto span surface: ${marker}`,
    );
  }
}

function assertParentHierarchy(spans: ReadableSpan[]): void {
  const agent = spans.find((span) => span.name.startsWith('invoke_agent'));
  const chain = spans.find((span) => span.name.startsWith('step '));
  const llm = spans.find((span) => span.name.startsWith('chat '));
  assert.ok(agent, 'invoke_agent span');
  assert.ok(chain, 'agent step span');
  assert.ok(llm, 'chat span');
  assert.equal(chain.parentSpanContext?.spanId, agent!.spanContext().spanId);
  assert.equal(llm.parentSpanContext?.spanId, chain.spanContext().spanId);
}

function resetSpans(): void {
  spanExporter.reset();
}

function finishedSpans(): ReadableSpan[] {
  return spanExporter.getFinishedSpans();
}

async function flushSpans(): Promise<void> {
  await tracerProvider.forceFlush();
}

test('fixture stream carries both metadata markers before any filter', () => {
  const { parts } = syntheticModel(fixtureParts());
  const blob = JSON.stringify(parts);
  assert.ok(blob.includes(REASONING_META_MARKER));
  assert.ok(blob.includes(FINISH_META_MARKER));
  assert.ok(blob.includes(REASONING_TEXT_MARKER));
});

test('filtered invokeStepOnModel: markers absent from spans; answer, tool and tokens present', async () => {
  resetSpans();
  const source = syntheticModel(fixtureParts());
  const model = wrapLanguageModel({
    model: source.model,
    middleware: [dropReasoningMiddleware()],
  });
  const result = await invokeStepOnModel(
    model,
    CAPS,
    stepRequest({ tools: tools() }),
    ctx(),
  );
  await flushSpans();
  const spans = finishedSpans();

  assert.equal(result.kind, 'ok');
  assert.equal(source.counts.doStream, 1);
  assertNoMarkers(spans, 'filtered');
  assertParentHierarchy(spans);

  if (result.kind === 'ok') {
    assert.ok(result.content.some((part) => part.type === 'text'));
    assert.equal(
      result.content
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join(''),
      'visible answer',
    );
    assert.deepEqual(
      result.toolCalls.map((call) => call.toolName),
      ['read_record'],
    );
    assert.deepEqual(result.quantity, { state: 'known', value: 7 });
    assert.deepEqual(result.tokens, { input: 4, output: 3 });
    assert.ok(!result.content.some((part) => part.type === 'reasoning'));
  }

  const outputBlob = serializedSpanSurfaces(spans);
  assert.ok(outputBlob.includes('visible answer'));
  assert.ok(outputBlob.includes('read_record'));
  assert.ok(outputBlob.includes('"gen_ai.usage.input_tokens":4'));
  assert.ok(outputBlob.includes('"gen_ai.usage.output_tokens":3'));
});

test('unfiltered control exports the reasoning-text marker so the span check can fail', async () => {
  resetSpans();
  const source = syntheticModel(fixtureParts());
  const result = await invokeStepOnModel(
    source.model,
    CAPS,
    stepRequest({ tools: tools() }),
    ctx(),
  );
  await flushSpans();
  const spans = finishedSpans();
  assert.equal(result.kind, 'ok');
  assert.ok(
    serializedSpanSurfaces(spans).includes(REASONING_TEXT_MARKER),
    'control: reasoning text marker must appear on exported spans without the filter',
  );
});

test('filtered output matches unfiltered on answer text, tool calls and usage only', async () => {
  const parts = fixtureParts();
  const filtered = await invokeStepOnModel(
    wrapLanguageModel({
      model: syntheticModel(parts).model,
      middleware: [dropReasoningMiddleware()],
    }),
    CAPS,
    stepRequest({ tools: tools() }),
    ctx(),
  );
  const unfiltered = await invokeStepOnModel(
    syntheticModel(parts).model,
    CAPS,
    stepRequest({ tools: tools() }),
    ctx(),
  );
  assert.equal(filtered.kind, 'ok');
  assert.equal(unfiltered.kind, 'ok');
  if (filtered.kind !== 'ok' || unfiltered.kind !== 'ok') {
    return;
  }
  assert.equal(
    filtered.content
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join(''),
    unfiltered.content
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join(''),
  );
  assert.deepEqual(filtered.toolCalls, unfiltered.toolCalls);
  assert.deepEqual(filtered.tokens, unfiltered.tokens);
  assert.ok(unfiltered.content.some((part) => part.type === 'reasoning'));
  assert.ok(!filtered.content.some((part) => part.type === 'reasoning'));
});

test('prepareWire records zero spans and stable wire identity with a registered context manager', async () => {
  resetSpans();
  const sse = (chunks: object[]) =>
    new Response(
      chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') +
        'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } },
    );
  let sends = 0;
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    script: () => {
      sends += 1;
      return sse([
        {
          id: 'wire-gen-1',
          object: 'chat.completion.chunk',
          model: MODEL,
          choices: [
            {
              index: 0,
              delta: { role: 'assistant', content: 'wire-only' },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'wire-gen-1',
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: {
            prompt_tokens: 4,
            completion_tokens: 3,
            total_tokens: 7,
            cost: 0.000123,
          },
        },
      ]);
    },
  });
  const invoker = createStepInvoker({
    transport,
    model: MODEL,
    routing: ROUTING,
    caps: CAPS,
    cleanupMs: 500,
  });
  const req = stepRequest();
  const first = await invoker.prepareWire(req);
  const second = await invoker.prepareWire(req);
  await flushSpans();

  assert.equal(sends, 0);
  assert.equal(finishedSpans().length, 0);
  assert.equal(first.sha256, second.sha256);
  assert.equal(first.size, second.size);
  assert.deepEqual(Buffer.from(first.bytes), Buffer.from(second.bytes));
  assert.equal(
    first.sha256,
    createHash('sha256').update(first.bytes).digest('hex'),
  );
});

test('refused permit sends nothing but still records error-status spans', async () => {
  resetSpans();
  let sends = 0;
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    script: () => {
      sends += 1;
      throw new Error('SEND_NOT_EXPECTED');
    },
  });
  const invoker = createStepInvoker({
    transport,
    model: MODEL,
    routing: ROUTING,
    caps: CAPS,
    cleanupMs: 500,
  });
  const result = await invoker.invokeNative(stepRequest(), {
    ...ctx(),
    consume: () => false,
  });
  await flushSpans();
  const spans = finishedSpans();

  assert.equal(result.kind, 'error');
  assert.equal(sends, 0);
  assert.ok(spans.length > 0);
  for (const span of spans) {
    assert.equal(span.status.code, SpanStatusCode.ERROR);
  }
});

test('no unexpected network attempt happened', () => {
  assert.equal(unexpectedNetworkAttempts, 0);
});
