// W6-05 T06: the production step invoker (createStepInvoker / invokeStepOnModel) over the guarded transport, offline.
// Run only through `pnpm test:step-invoker` (loopback-only network namespace, empty environment). No credential,
// provider call or real network path is used: the scripted transport answers synthetic completions. The exact-pin
// wire proofs (C01, H01, H02) and header effect-id availability are NOT proven here. Erasable TypeScript only.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type {
  LanguageModelV4,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import type { ModelMessage, OutputInterface, ToolSet } from 'ai';
import type { LaneNativeRequest } from '../../dist/execution/execute-generation.js';
import type { StepResultMapped } from '../../dist/execution/step-invoker.js';
import type { StreamGuardCaps } from '../../dist/execution/stream-guard.js';

// ---- isolation guard: built-ins only, before any SDK import ------------------------------------------------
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

const { createOpenRouter } = await import('@openrouter/ai-sdk-provider');
const {
  generateText,
  experimental_streamTextLowMemory: streamLow,
  isStepCount,
  tool,
  Output,
} = await import('ai');
const { z } = await import('zod');
const {
  createPreviewHandoff,
  createStepInvoker,
  createTransport,
  TransportRefused,
  invokeStepOnModel,
  laneContent,
  laneToolCalls,
  nativeFailure,
  quantityFromUsage,
  tokensFromUsage,
  costFromMetadata,
} = await import('../../dist/execution/index.js');
const { streamedCompletion } = await import('./completion-sse.ts');

const BASE = 'https://openrouter.invalid/api/v1';
const MODEL = 'openai/gpt-4o-mini';
const ROUTING = {
  only: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
};
const USAGE = {
  prompt_tokens: 4,
  completion_tokens: 3,
  total_tokens: 7,
  cost: 0.000123,
};
const CAPS: StreamGuardCaps = {
  events: 8192,
  textUnits: 16384,
  metadataBytes: 512 * 1024,
  rawBytes: 2 * 1024 * 1024,
};
const bounds = {
  baseURL: BASE,
  endpointPath: '/chat/completions' as const,
  maxRequestBytes: 64 * 1024,
  maxResponseBytes: 1024 * 1024,
  effectIdHeaders: ['x-generation-id'],
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const completion = (
  content: string | null,
  finish = 'stop',
  extra: Json = {},
  headers: Record<string, string> = {},
): Response =>
  new Response(
    JSON.stringify({
      id: 'fixture-gen-1',
      object: 'chat.completion',
      created: 1711115037,
      model: MODEL,
      provider: 'OpenAI',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content, ...extra },
          finish_reason: finish,
          logprobs: null,
        },
      ],
      usage: USAGE,
    }),
    {
      status: 200,
      headers: { 'content-type': 'application/json', ...headers },
    },
  );
const toolCalls = (): Response =>
  completion(null, 'tool_calls', {
    tool_calls: [
      {
        id: 'c1',
        type: 'function',
        function: { name: 'read_record', arguments: '{"id":"rec-a"}' },
      },
    ],
  });

const LabelSchema = z.strictObject({ label: z.string().min(1).max(120) });
const labelOutput: OutputInterface = Output.object({ schema: LabelSchema });
const tools = (): ToolSet => ({
  read_record: tool({
    description: 'Read one record.',
    inputSchema: z.strictObject({ id: z.string() }),
  }),
});
const request = (
  over: Partial<LaneNativeRequest<ModelMessage, ToolSet, OutputInterface>> = {},
) => ({
  instructions: 'Be brief.',
  messages: [{ role: 'user' as const, content: 'hello' }],
  toolChoice: 'auto' as const,
  maxOutputTokens: 512,
  abortSignal: new AbortController().signal,
  ...over,
});

type Script = (wire: Uint8Array, index: number) => Response | Promise<Response>;
async function makeInvoker(
  script: Script,
  over: Partial<typeof bounds> & {
    caps?: StreamGuardCaps;
    timeout?: { firstChunkMs?: number; chunkMs?: number };
  } = {},
) {
  const wires: Uint8Array[] = [];
  const { caps, timeout, ...boundOver } = over;
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    ...boundOver,
    script: async (wire) => {
      wires.push(wire);
      return streamedCompletion(await script(wire, wires.length - 1));
    },
  });
  const invoker = createStepInvoker({
    transport,
    model: MODEL,
    routing: ROUTING,
    caps: caps ?? CAPS,
    cleanupMs: 500,
    ...(timeout === undefined ? {} : { timeout }),
  });
  return { invoker, wires };
}
const ctx = (
  over: Partial<
    Parameters<ReturnType<typeof createStepInvoker>['invokeNative']>[1]
  > = {},
) => ({
  consume: () => true,
  onEffectId: () => undefined,
  ...over,
});
const sha = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');
const tick = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

// ---- the former generateText specimen, as the equivalence oracle --------------------------------------------
async function specimen(
  script: (wire: Uint8Array) => Response,
  req: ReturnType<typeof request>,
) {
  const provider = createOpenRouter({
    apiKey: 'fixture-only-not-a-real-key',
    baseURL: BASE,
    compatibility: 'strict',
    fetch: async (input, init) =>
      script(
        new Uint8Array(await new Request(input as string, init).arrayBuffer()),
      ),
  });
  const model = provider.chat(MODEL, {
    provider: ROUTING,
    usage: { include: true },
  });
  try {
    const result = await generateText({
      model,
      instructions: req.instructions,
      messages: [...req.messages],
      ...('tools' in req && req.tools !== undefined
        ? { tools: req.tools }
        : {}),
      toolChoice: req.toolChoice,
      maxOutputTokens: req.maxOutputTokens,
      ...('output' in req && req.output !== undefined
        ? { output: req.output }
        : {}),
      stopWhen: isStepCount(1),
      maxRetries: 0,
      abortSignal: req.abortSignal,
    });
    return {
      kind: 'ok' as const,
      finishReason: result.finishReason,
      toolCalls: laneToolCalls(result.toolCalls),
      content: laneContent(result.content),
      responseMessages: result.responseMessages,
      ...('output' in req &&
      req.output !== undefined &&
      result.finishReason === 'stop'
        ? { object: result.output }
        : {}),
      quantity: quantityFromUsage(result.usage),
      tokens: tokensFromUsage(result.usage),
      cost: costFromMetadata(result.providerMetadata),
      cleanup: 'confirmed' as const,
    };
  } catch (error) {
    return nativeFailure(error);
  }
}

// ---- send guard ------------------------------------------------------------------------------------------------
test('consume false gives zero fixture requests and an error result', async () => {
  const { invoker, wires } = await makeInvoker(() => completion('hi'));
  const result = await invoker.invokeNative(
    request(),
    ctx({ consume: () => false }),
  );
  assert.equal(wires.length, 0);
  assert.equal(result.kind, 'error');
  if (result.kind === 'error') {
    assert.equal(result.transient, false);
  }
});

test('an oversize request, a 302 and an oversize response are refused', async () => {
  const small = await makeInvoker(() => completion('hi'), {
    maxRequestBytes: 32,
  });
  const tooBig = await small.invoker.invokeNative(request(), ctx());
  assert.equal(tooBig.kind, 'error');
  assert.equal(small.wires.length, 0);

  const redirect = await makeInvoker(
    () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://elsewhere.invalid/' },
      }),
  );
  const redirected = await redirect.invoker.invokeNative(request(), ctx());
  assert.equal(redirected.kind, 'error');
  assert.equal(redirect.wires.length, 1, 'no follow, no second request');

  const big = await makeInvoker(() => completion('x'.repeat(5000)), {
    maxResponseBytes: 600,
  });
  const oversized = await big.invoker.invokeNative(request(), ctx());
  assert.equal(oversized.kind, 'error');
  assert.equal(oversized.cleanup, 'confirmed');
});

// ---- wire identity -----------------------------------------------------------------------------------------------
test('prepareWire sha256 equals the bytes the fixture received for text, tool and object steps; two calls are identical; capture sends nothing', async () => {
  const cases: [string, ReturnType<typeof request>, () => Response][] = [
    ['text', request(), () => completion('hi')],
    ['tool', request({ tools: tools() }), toolCalls],
    [
      'object',
      request({ output: labelOutput }),
      () => completion('{"label":"x"}'),
    ],
  ];
  for (const [name, req, reply] of cases) {
    const { invoker, wires } = await makeInvoker(reply);
    const first = await invoker.prepareWire(req);
    const second = await invoker.prepareWire(req);
    assert.equal(wires.length, 0, `${name}: capture made zero requests`);
    assert.deepEqual(Buffer.from(first.bytes), Buffer.from(second.bytes), name);
    assert.equal(first.size, first.bytes.byteLength, name);
    assert.equal(first.sha256, sha(first.bytes), name);
    await invoker.invokeNative(req, ctx());
    assert.equal(wires.length, 1, name);
    const sent = wires[0] as Uint8Array;
    assert.equal(
      sha(sent),
      first.sha256,
      `${name}: sent bytes match the prepared wire`,
    );
    assert.deepEqual(Buffer.from(sent), Buffer.from(first.bytes), name);
  }
});

test('the wire carries the output cap and the result carries the provider token counts', async () => {
  const { invoker, wires } = await makeInvoker(() => completion('hi'));
  const req = request({}) satisfies { maxOutputTokens: number };
  const prepared = await invoker.prepareWire(req);
  const body = JSON.parse(Buffer.from(prepared.bytes).toString('utf8'));
  assert.equal(body.max_tokens, 512);
  assert.equal(body.provider.require_parameters, true);
  const result = await invoker.invokeNative(req, ctx());
  assert.deepEqual(Buffer.from(wires[0]!), Buffer.from(prepared.bytes));
  assert.deepEqual(result.tokens, { input: 4, output: 3 });
  // An unreported usage block gives no counts, never zeros.
  assert.deepEqual(tokensFromUsage(undefined), {});
});

// ---- streamText equivalence ----------------------------------------------------------------------------------------
test('the former generateText fixtures give equal mapped results through the stream invoker', async () => {
  const cases: [string, ReturnType<typeof request>, () => Response][] = [
    ['text', request(), () => completion('Hello there')],
    ['tool calls', request({ tools: tools() }), toolCalls],
    [
      'object',
      request({ output: labelOutput }),
      () => completion('{"label":"x"}'),
    ],
    ['length stop', request(), () => completion('cut', 'length')],
  ];
  for (const [name, req, reply] of cases) {
    const { invoker } = await makeInvoker(reply);
    const streamed = await invoker.invokeNative(req, ctx());
    const generated = await specimen(reply, req);
    assert.equal(streamed.kind, generated.kind, name);
    if (streamed.kind !== 'ok' || generated.kind !== 'ok') {
      continue;
    }
    assert.equal(streamed.finishReason, generated.finishReason, name);
    assert.deepEqual(streamed.toolCalls, generated.toolCalls, name);
    assert.deepEqual(streamed.content, generated.content, name);
    assert.deepEqual(streamed.quantity, generated.quantity, name);
    assert.deepEqual(streamed.cost, generated.cost, name);
    assert.deepEqual(streamed.object, generated.object, name);
    assert.deepEqual(streamed.cleanup, generated.cleanup, name);
    assert.equal(
      streamed.responseMessages.length,
      generated.responseMessages.length,
      name,
    );
  }
});

test('error classification matches: NoObjectGeneratedError keeps usage; APICallError arrives as a stream error part', async () => {
  const invalid = request({ output: labelOutput });
  const badObject = () => completion('{"label":""}');
  const { invoker } = await makeInvoker(badObject);
  const streamed = await invoker.invokeNative(invalid, ctx());
  const generated = await specimen(badObject, invalid);
  assert.deepEqual(streamed, generated);
  assert.equal(streamed.kind, 'error');
  if (streamed.kind === 'error') {
    assert.deepEqual(streamed.quantity, { state: 'known', value: 7 });
  }

  for (const [status, transient] of [
    [500, true],
    [429, true],
    [400, false],
  ] as const) {
    const failing = () =>
      new Response(
        JSON.stringify({ error: { message: 'fixture error', code: status } }),
        {
          status,
          headers: { 'content-type': 'application/json' },
        },
      );
    const run = await makeInvoker(failing);
    const result = await run.invoker.invokeNative(request(), ctx());
    const reference = await specimen(failing, request());
    assert.deepEqual(result, reference, `status ${status}`);
    assert.equal(
      result.kind === 'error' && result.transient,
      transient,
      `status ${status}`,
    );
    assert.equal(run.wires.length, 1, 'no retry');
  }
});

// ---- effect id -------------------------------------------------------------------------------------------------------
test('a header id reaches onEffectId exactly once, before the first text-delta is offered', async () => {
  const order: string[] = [];
  const { invoker } = await makeInvoker(() =>
    completion('hello', 'stop', {}, { 'x-generation-id': 'hdr-1' }),
  );
  const preview = createPreviewHandoff<string>({
    maxChunks: 8,
    maxBytes: 1024,
    drainMs: 50,
    publish: async () => undefined,
  });
  const offer = preview.offer.bind(preview);
  preview.offer = (chunk, bytes) => {
    order.push('offer');
    offer(chunk, bytes);
  };
  const result = await invoker.invokeNative(
    request(),
    ctx({ preview, onEffectId: (id) => void order.push(`id:${id}`) }),
  );
  assert.equal(result.kind, 'ok');
  // The header id arrives first; the later response-metadata id is the same port's to deduplicate.
  assert.equal(order[0], 'id:hdr-1');
  assert.equal(order.filter((entry) => entry === 'id:hdr-1').length, 1);
  assert.ok(
    order.indexOf('offer') > 0,
    'the id precedes the first offered text-delta',
  );
});

test('conflicting header and response-metadata ids both reach onEffectId', async () => {
  const ids: string[] = [];
  const { invoker } = await makeInvoker(() =>
    completion('hello', 'stop', {}, { 'x-generation-id': 'hdr-1' }),
  );
  await invoker.invokeNative(
    request(),
    ctx({ onEffectId: (id) => void ids.push(id) }),
  );
  await tick();
  assert.deepEqual(ids, ['hdr-1', 'fixture-gen-1']);
});

test('an onEffectId that never resolves does not delay the stream or change the result', async () => {
  const { invoker } = await makeInvoker(() =>
    completion('hello', 'stop', {}, { 'x-generation-id': 'hdr-1' }),
  );
  const blocked = await invoker.invokeNative(
    request(),
    ctx({ onEffectId: () => new Promise<void>(() => undefined) }),
  );
  const plain = await invoker.invokeNative(request(), ctx());
  assert.deepEqual(blocked, plain);
});

test('without the header the first response-metadata id is delivered; without either the port is not called', async () => {
  const ids: string[] = [];
  const { invoker } = await makeInvoker(() => completion('hello'));
  assert.equal(
    (
      await invoker.invokeNative(
        request(),
        ctx({ onEffectId: (id) => void ids.push(id) }),
      )
    ).kind,
    'ok',
  );
  await tick();
  assert.deepEqual(ids, ['fixture-gen-1']);

  const none: string[] = [];
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    script: () => {
      const chunk = (delta: Json, finish: string | null) =>
        `data: ${JSON.stringify({ object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      return new Response(
        [
          chunk({ role: 'assistant', content: 'hi' }, null),
          chunk({}, 'stop'),
          'data: [DONE]\n\n',
        ].join(''),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  const bare = createStepInvoker({
    transport,
    model: MODEL,
    routing: ROUTING,
    caps: CAPS,
  });
  await bare.invokeNative(
    request(),
    ctx({ onEffectId: (id) => void none.push(id) }),
  );
  await tick();
  assert.deepEqual(none, [], 'an id is never invented');
});

// ---- transport factory -------------------------------------------------------------------------------------------------
test('scripted receives the exact bytes after consume; an unknown kind throws', async () => {
  const events: string[] = [];
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    script: (wire) => {
      events.push(`script:${wire.byteLength}`);
      return completion('hi');
    },
  });
  const invoker = createStepInvoker({
    transport,
    model: MODEL,
    routing: ROUTING,
    caps: CAPS,
  });
  await invoker.invokeNative(
    request(),
    ctx({
      consume: (bytes) => (events.push(`consume:${bytes.byteLength}`), true),
    }),
  );
  assert.equal(events.length, 2);
  assert.equal(
    events[0]?.replace('consume', 'x'),
    events[1]?.replace('script', 'x'),
  );
  assert.match(events[0] ?? '', /^consume:/);
  await assert.rejects(
    createTransport({ kind: 'mock', ...bounds } as never),
    TypeError,
  );
});

// ---- single consumer and the guard ---------------------------------------------------------------------------------------
function v4(parts: LanguageModelV4StreamPart[]) {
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
  return { model, counts };
}
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
const finish = (
  unified: 'stop' | 'tool-calls' = 'stop',
): LanguageModelV4StreamPart => ({
  type: 'finish',
  finishReason: { unified, raw: unified },
  usage,
});

test('doStream is called once per step, and a second fullStream read throws', async () => {
  const source = v4([
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', delta: 'hi' },
    { type: 'text-end', id: 't' },
    finish(),
  ]);
  const result = await invokeStepOnModel(source.model, CAPS, request(), ctx());
  assert.equal(result.kind, 'ok');
  assert.equal(source.counts.doStream, 1);
  const probe = streamLow({
    model: v4([{ type: 'stream-start', warnings: [] }, finish()]).model,
    prompt: 'x',
    maxRetries: 0,
  });
  void probe.fullStream;
  assert.throws(() => probe.fullStream, /already consumed|AlreadyConsumed/i);
});

test('a tool-call step passes the guard; a part outside the allowed set is refused', async () => {
  const toolStep = v4([
    { type: 'stream-start', warnings: [] },
    { type: 'tool-input-start', id: 'c1', toolName: 'read_record' },
    { type: 'tool-input-delta', id: 'c1', delta: '{"id":"rec-a"}' },
    { type: 'tool-input-end', id: 'c1' },
    {
      type: 'tool-call',
      toolCallId: 'c1',
      toolName: 'read_record',
      input: '{"id":"rec-a"}',
    },
    finish('tool-calls'),
  ]);
  const passed = await invokeStepOnModel(
    toolStep.model,
    CAPS,
    request({ tools: tools() }),
    ctx(),
  );
  assert.equal(passed.kind, 'ok');
  if (passed.kind === 'ok') {
    assert.deepEqual(
      passed.toolCalls.map((call) => call.toolName),
      ['read_record'],
    );
  }

  const unsupported = v4([
    { type: 'stream-start', warnings: [] },
    { type: 'source', sourceType: 'url', id: 's', url: 'https://x.invalid' },
    finish(),
  ]);
  const refused = await invokeStepOnModel(
    unsupported.model,
    CAPS,
    request(),
    ctx(),
  );
  assert.equal(refused.kind, 'error');
  assert.equal(unsupported.counts.doStream, 1);
});

test('reasoning bytes settle with the measured usage, are never offered to the preview sink, and an over-cap stream is refused', async () => {
  const parts = (delta: string): LanguageModelV4StreamPart[] => [
    { type: 'stream-start', warnings: [] },
    { type: 'reasoning-start', id: 'r' },
    { type: 'reasoning-delta', id: 'r', delta },
    { type: 'reasoning-end', id: 'r' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', delta: 'answer' },
    { type: 'text-end', id: 't' },
    finish(),
  ];
  const offered: string[] = [];
  const preview = createPreviewHandoff<string>({
    maxChunks: 8,
    maxBytes: 1024,
    drainMs: 50,
    publish: async (chunk) => void offered.push(chunk),
  });
  const ok = await invokeStepOnModel(
    v4(parts('SECRET-REASONING')).model,
    CAPS,
    request(),
    ctx({ preview }),
  );
  await preview.drain();
  assert.equal(ok.kind, 'ok');
  if (ok.kind === 'ok') {
    assert.deepEqual(ok.quantity, { state: 'known', value: 2 });
    assert.ok(ok.content.some((part) => part.type === 'reasoning'));
  }
  assert.equal(offered.join(''), 'answer');
  assert.ok(!offered.join('').includes('SECRET'));

  const over = await invokeStepOnModel(
    v4(parts('x'.repeat(4000))).model,
    { events: 100, textUnits: 100, metadataBytes: 1024, rawBytes: 4096 },
    request(),
    ctx(),
  );
  assert.equal(over.kind, 'error');
});

// ---- preview -------------------------------------------------------------------------------------------------------------
test('preview text is offered; a throwing, stalled or absent publisher gives the same step result', async () => {
  const reply = () => completion('Hello world');
  const { invoker } = await makeInvoker(reply);
  const baseline = await invoker.invokeNative(request(), ctx());
  const seen: string[] = [];
  const delivered = createPreviewHandoff<string>({
    maxChunks: 8,
    maxBytes: 1024,
    drainMs: 50,
    publish: async (chunk) => void seen.push(chunk),
  });
  assert.deepEqual(
    await invoker.invokeNative(request(), ctx({ preview: delivered })),
    baseline,
  );
  await delivered.drain();
  assert.equal(seen.join(''), 'Hello world');
  const throws = createPreviewHandoff<string>({
    maxChunks: 8,
    maxBytes: 1024,
    drainMs: 50,
    publish: async () => {
      throw new Error('down');
    },
  });
  assert.deepEqual(
    await invoker.invokeNative(request(), ctx({ preview: throws })),
    baseline,
  );
  const stalls = createPreviewHandoff<string>({
    maxChunks: 1,
    maxBytes: 1024,
    drainMs: 50,
    publish: () => new Promise<void>(() => undefined),
  });
  assert.deepEqual(
    await invoker.invokeNative(request(), ctx({ preview: stalls })),
    baseline,
  );
});

// ---- streaming witnesses over the real adapter wire (RH08-05: transferred from the retired owner loop) -----------------
// The scripted transport serves real OpenRouter SSE bytes; one POST, one reader and the guard are production code.
// Caps, 500 ms cleanup and the 100 ms stall bounds below are fixture values, not production policy.
type Frame = string | (() => Promise<string | undefined>);
type Body = { cancelled: boolean; pulls: number };
const sseFrame = (delta: Json, finish: string | null = null): string =>
  `data: ${JSON.stringify({
    id: 'fixture-gen-1',
    object: 'chat.completion.chunk',
    created: 1711115037,
    model: MODEL,
    provider: 'OpenAI',
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;
const sseText = (pieces: string[], finish: string | null = 'stop'): Frame[] => [
  sseFrame({ role: 'assistant', content: '' }),
  ...pieces.map((piece) => sseFrame({ content: piece })),
  ...(finish === null
    ? []
    : [
        sseFrame({}, finish),
        `data: ${JSON.stringify({ id: 'fixture-gen-1', object: 'chat.completion.chunk', created: 1711115037, model: MODEL, provider: 'OpenAI', choices: [], usage: USAGE })}\n\n`,
        'data: [DONE]\n\n',
      ]),
];
/** One pull per frame; `ack` is what the underlying HTTP body's cancel waits for (default: immediate). */
function sseBody(frames: Frame[], body: Body, ack?: Promise<void>): Response {
  let index = 0;
  return new Response(
    new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          body.pulls += 1;
          const frame = frames[index++];
          const text = typeof frame === 'function' ? await frame() : frame;
          if (text === undefined) {
            return controller.close();
          }
          controller.enqueue(new TextEncoder().encode(text));
        },
        cancel() {
          body.cancelled = true;
          return ack;
        },
      },
      { highWaterMark: 0 },
    ),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );
}
const hang = (): Promise<undefined> => new Promise(() => undefined);
const textOf = (result: StepResultMapped): string =>
  result.kind === 'ok'
    ? result.content.map((part) => part.text ?? '').join('')
    : '';
async function runOnce(
  frames: Frame[],
  over: Parameters<typeof makeInvoker>[1] = {},
  signal?: AbortSignal,
  ack?: Promise<void>,
) {
  const body: Body = { cancelled: false, pulls: 0 };
  const { invoker, wires } = await makeInvoker(
    () => sseBody(frames, body, ack) as Response,
    over,
  );
  const result = await invoker.invokeNative(
    request(signal === undefined ? {} : { abortSignal: signal }),
    ctx(),
  );
  return { result, body, wires };
}

test('selected caps: 8,192 units in 4-, 16- and 64-unit events succeed with exact text and one POST; the original restrictive M/B refuse 4- and 16-unit events with one cancel', async () => {
  for (const units of [4, 16, 64]) {
    const pieces = Array.from({ length: 8192 / units }, () =>
      'a'.repeat(units),
    );
    const ok = await runOnce(sseText(pieces));
    assert.equal(ok.result.kind, 'ok', `${units}-unit events`);
    assert.equal(textOf(ok.result), 'a'.repeat(8192));
    assert.equal(ok.wires.length, 1);
    assert.equal(ok.body.cancelled, false);
    if (units === 64) {
      continue;
    }
    const restrictive = await runOnce(sseText(pieces), {
      caps: { ...CAPS, metadataBytes: 64 * 1024, rawBytes: 256 * 1024 },
    });
    assert.equal(restrictive.result.kind, 'error', `restrictive ${units}`);
    assert.equal(restrictive.body.cancelled, true);
    assert.equal(restrictive.result.cleanup, 'confirmed');
    assert.equal(restrictive.wires.length, 1, 'no resend');
  }
});

test('stream terminals: truncated and length finishes are not a stop, an in-band error is an error, each with one POST and no resend', async () => {
  const truncated = await runOnce(sseText(['Hel'], null));
  assert.equal(
    truncated.result.kind === 'ok' && truncated.result.finishReason,
    'other',
  );
  assert.equal(truncated.wires.length, 1);
  const length = await runOnce(sseText(['Hel'], 'length'));
  assert.equal(
    length.result.kind === 'ok' && length.result.finishReason,
    'length',
  );
  assert.equal(length.wires.length, 1);
  const inBand = await runOnce([
    sseFrame({ role: 'assistant', content: 'Hel' }),
    `data: ${JSON.stringify({ error: { message: 'boom', code: 500 } })}\n\n`,
  ]);
  assert.equal(inBand.result.kind, 'error');
  assert.equal(inBand.wires.length, 1);
});

test('abort while a read is pending reaches the underlying HTTP body, with no resend', async () => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 40);
  const run = await runOnce(
    [...sseText(['Hel', 'lo'], null), hang],
    {},
    controller.signal,
  );
  assert.equal(run.result.kind, 'error');
  for (let waited = 0; !run.body.cancelled && waited < 1000; waited += 10) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(run.body.cancelled, true, 'the HTTP body saw cancel');
  assert.equal(run.wires.length, 1, 'no resend');
});

test('a delayed source cancel acknowledgement confirms; a rejected one is unconfirmed at once and a missing one at the cleanup bound', async () => {
  const held = (ack: () => Promise<void>): LanguageModelV4 => ({
    specificationVersion: 'v4',
    provider: 'fixture',
    modelId: 'fixture-held',
    supportedUrls: {},
    async doGenerate() {
      throw new Error('GENERATE_NOT_EXPECTED');
    },
    async doStream() {
      return {
        stream: new ReadableStream<LanguageModelV4StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 't' });
            controller.enqueue({ type: 'text-delta', id: 't', delta: 'Hel' });
          },
          cancel: () => ack(),
        }),
      };
    },
  });
  for (const ack of ['delayed', 'rejected', 'never'] as const) {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 40);
    const started = performance.now();
    const result = await invokeStepOnModel(
      held(() =>
        ack === 'delayed'
          ? new Promise<void>((resolve) => setTimeout(resolve, 150))
          : ack === 'rejected'
            ? Promise.reject(new Error('cancel failed'))
            : new Promise<void>(() => undefined),
      ),
      CAPS,
      request({ abortSignal: controller.signal }),
      ctx(),
      500,
    );
    const elapsed = performance.now() - started;
    assert.equal(result.kind, 'error', ack);
    assert.equal(
      result.cleanup,
      ack === 'delayed' ? 'confirmed' : 'unconfirmed',
      ack,
    );
    assert.ok(
      ack === 'delayed'
        ? elapsed >= 150 && elapsed < 500
        : ack === 'rejected'
          ? elapsed < 400
          : elapsed >= 500 && elapsed < 1500,
      `${ack}: ${elapsed} ms`,
    );
  }
});

test('abort while the send is still pending: the late body is cancelled before any read and no second send happens', async () => {
  const body: Body = { cancelled: false, pulls: 0 };
  let release: (() => void) | undefined;
  const late = new Promise<void>((resolve) => (release = resolve));
  const { invoker, wires } = await makeInvoker(async () => {
    await late;
    const response = sseBody(sseText(['x']), body);
    response.headers.set('x-generation-id', 'gen-late');
    return response as Response;
  });
  const ids: string[] = [];
  const controller = new AbortController();
  const run = invoker.invokeNative(
    request({ abortSignal: controller.signal }),
    ctx({ onEffectId: (id) => void ids.push(id) }),
  );
  await tick();
  controller.abort();
  assert.equal((await run).kind, 'error');
  release?.();
  for (let waited = 0; !body.cancelled && waited < 1000; waited += 10) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(body.cancelled, true, 'the late body was cancelled');
  assert.equal(body.pulls, 0, 'the late body was never read');
  assert.deepEqual(ids, ['gen-late'], 'its generation id is still reported');
  assert.equal(wires.length, 1, 'no second send');
});

test('a response-metadata id on a part the guard refuses is still reported', async () => {
  const ids: string[] = [];
  const source = v4([
    { type: 'stream-start', warnings: [] },
    { type: 'response-metadata', id: 'gen-refused' },
    finish(),
  ]);
  const result = await invokeStepOnModel(
    source.model,
    { ...CAPS, events: 1 },
    request(),
    ctx({ onEffectId: (id) => void ids.push(id) }),
  );
  assert.equal(result.kind, 'error');
  assert.deepEqual(ids, ['gen-refused']);
});

test('native stall bounds: first-chunk and chunk timeouts end the step as an error with the body cancelled and no resend', async () => {
  const timeout = { firstChunkMs: 100, chunkMs: 100 };
  const first = await runOnce([hang], { timeout });
  assert.equal(first.result.kind, 'error');
  assert.equal(first.body.cancelled, true);
  assert.equal(first.wires.length, 1);
  const stalled = await runOnce([...sseText(['Hel'], null), hang], { timeout });
  assert.equal(stalled.result.kind, 'error');
  assert.equal(stalled.body.cancelled, true);
  assert.equal(stalled.wires.length, 1);
});

test('no unexpected network attempt happened', () => {
  assert.equal(unexpectedNetworkAttempts, 0);
});

test('live max_price routing is serialized on the prepared and sent wire', async () => {
  const routing = {
    ...ROUTING,
    max_price: { prompt: 0.15, completion: 0.6, request: 0 },
  };
  const wires: Uint8Array[] = [];
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    script: async (wire) => {
      wires.push(wire);
      return streamedCompletion(completion('hi'));
    },
  });
  const invoker = createStepInvoker({
    transport,
    model: MODEL,
    routing,
    caps: CAPS,
    cleanupMs: 500,
  });
  const req = request();
  const prepared = await invoker.prepareWire(req);
  const body = JSON.parse(Buffer.from(prepared.bytes).toString('utf8'));
  assert.deepEqual(body.provider, routing);
  assert.equal(prepared.sha256, sha(prepared.bytes));
  await invoker.invokeNative(req, ctx());
  assert.equal(wires.length, 1);
  const sent = JSON.parse(Buffer.from(wires[0]!).toString('utf8'));
  assert.deepEqual(sent.provider, routing);
  assert.deepEqual(Buffer.from(wires[0]!), Buffer.from(prepared.bytes));
  for (const key of [
    'text_prompt_completion_billing_only',
    'no_request_priced_features',
    'no_paid_plugins',
    'no_server_tools',
    'no_byok',
  ]) {
    assert.equal(
      key in body.provider,
      false,
      `financial policy descriptor leaked onto wire: ${key}`,
    );
    assert.equal(
      key in sent.provider,
      false,
      `financial policy descriptor leaked onto sent wire: ${key}`,
    );
  }
});

test('prepareWire preserves Error identity and wraps non-Error failures without exposing SDK text', async () => {
  const refused = new TransportRefused('url');
  const errorTransport = {
    fetchFor: () => async () => {
      throw refused;
    },
    providerSettings: () => ({ baseURL: BASE, apiKey: 'fixture' }),
  };
  const errorInvoker = createStepInvoker({
    transport: errorTransport,
    model: MODEL,
    routing: ROUTING,
    caps: CAPS,
  });
  await assert.rejects(
    () => errorInvoker.prepareWire(request()),
    (error: unknown) => error === refused,
  );

  const stringTransport = {
    fetchFor: () => async () => {
      throw 'secret-sdk-string';
    },
    providerSettings: () => ({ baseURL: BASE, apiKey: 'fixture' }),
  };
  const stringInvoker = createStepInvoker({
    transport: stringTransport,
    model: MODEL,
    routing: ROUTING,
    caps: CAPS,
  });
  await assert.rejects(
    () => stringInvoker.prepareWire(request()),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, 'wire not captured');
      assert.equal(error.cause, 'secret-sdk-string');
      assert.equal(String(error).includes('secret-sdk-string'), false);
      return true;
    },
  );
});

test('createStepInvoker refuses routing that could fall back or retain data', async () => {
  const transport = await createTransport({
    kind: 'scripted',
    ...bounds,
    script: () => new Response(''),
  });
  for (const routing of [
    { ...ROUTING, allow_fallbacks: true },
    { ...ROUTING, allow_fallbacks: undefined },
    { ...ROUTING, zdr: false },
    { ...ROUTING, only: [] },
    { ...ROUTING, require_parameters: false },
    { ...ROUTING, require_parameters: undefined },
    { ...ROUTING, data_collection: 'allow' },
    { allow_fallbacks: false, zdr: true },
  ]) {
    assert.throws(
      () => createStepInvoker({ transport, model: MODEL, routing, caps: CAPS }),
      TypeError,
    );
  }
});
