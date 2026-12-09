// AI-D01-01: the maintained OpenRouter V4 chat adapter, driven through the pinned AI SDK against a synthetic
// HTTP fixture. Run only through `pnpm test:openrouter` (loopback-only network namespace, empty environment).
// No credential, provider call or real network path is used; the OS namespace is the network boundary and the
// global fetch sentinel plus the fixture fetch are defense in depth. Erasable TypeScript only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import type { LanguageModel } from 'ai';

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
  // Only the two variables the Node test runner itself adds may be present.
  const environmentIsEmpty = Object.keys(process.env).every(
    (key) => key === 'NODE_TEST_CONTEXT' || key === 'NODE_TEST_WORKER_ID',
  );
  if (
    process.platform !== 'linux' ||
    interfaces.length !== 1 ||
    interfaces[0] !== 'lo' ||
    !environmentIsEmpty
  ) {
    throw new Error('OPENROUTER_OFFLINE_REQUIRED');
  }
}
requireOffline();

let unexpectedNetworkAttempts = 0;
const globalFetchSentinel = ((): never => {
  unexpectedNetworkAttempts += 1;
  throw new Error('UNEXPECTED_NETWORK');
}) as unknown as typeof fetch;
globalThis.fetch = globalFetchSentinel;

const { createOpenRouter } = await import('@openrouter/ai-sdk-provider');
const { generateText, streamText, Output, tool, isStepCount } =
  await import('ai');
const { z } = await import('zod');

const MODEL = 'openai/gpt-4o-mini';
const DUMMY = 'fixture-only-not-a-real-key';
const BASE = 'https://openrouter.ai/api/v1';
const URL_ = `${BASE}/chat/completions`;
const ROUTING = {
  only: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
} as const;
const USAGE = {
  prompt_tokens: 4,
  completion_tokens: 3,
  total_tokens: 7,
  cost: 0.000123,
  prompt_tokens_details: { cached_tokens: 1 },
  completion_tokens_details: { reasoning_tokens: 0 },
};
const ZERO_USAGE = {
  prompt_tokens: 0,
  completion_tokens: 0,
  total_tokens: 0,
  cost: 0,
};
const deadline = () => AbortSignal.timeout(2000);

// ---- fixture ----------------------------------------------------------------------------------------------
// Untyped wire JSON from the synthetic fixture and SDK results.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
type Observed = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Json;
  signal: AbortSignal;
};
type Step = (
  request: Request,
  observed: Observed,
) => Response | Promise<Response>;

function fixture(steps: Step[]) {
  const queue = [...steps];
  const observed: Observed[] = [];
  const fixtureFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const text = await request.text();
    assert.ok(text.length <= 16 * 1024, 'fixture request body bound');
    const record: Observed = {
      url: request.url,
      method: request.method,
      headers: Object.fromEntries(request.headers),
      body: text ? (JSON.parse(text) as Json) : {},
      signal: request.signal,
    };
    observed.push(record);
    const next = queue.shift();
    if (!next) {
      throw new Error('UNEXPECTED_FIXTURE_CALL');
    }
    return next(request, record);
  };
  return { fixtureFetch, observed, remaining: () => queue.length };
}

function model(
  steps: Step[],
  options: {
    compatibility?: 'strict' | 'compatible' | null;
    settings?: Json;
  } = {},
) {
  const f = fixture(steps);
  const compatibility =
    options.compatibility === undefined ? 'strict' : options.compatibility;
  const provider = createOpenRouter({
    apiKey: DUMMY,
    baseURL: BASE,
    ...(compatibility ? { compatibility } : {}),
    fetch: f.fixtureFetch,
  });
  const chat = provider.chat(
    MODEL,
    options.settings ?? { provider: ROUTING, usage: { include: true } },
  );
  return { ...f, model: chat };
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const completion = (
  content: string | null,
  extra: { usage?: Json | null; message?: Json; finish?: string } = {},
) => ({
  id: 'fixture-gen-1',
  object: 'chat.completion',
  created: 1711115037,
  model: MODEL,
  provider: 'OpenAI',
  choices: [
    {
      index: 0,
      message: { role: 'assistant', content, ...(extra.message ?? {}) },
      finish_reason: extra.finish ?? 'stop',
      logprobs: null,
    },
  ],
  ...(extra.usage === null ? {} : { usage: extra.usage ?? USAGE }),
});

const toolCallResponse = (name: string, args: string) =>
  jsonResponse(
    completion(null, {
      finish: 'tool_calls',
      message: {
        tool_calls: [
          {
            id: 'call-fixture',
            type: 'function',
            function: { name, arguments: args },
          },
        ],
      },
    }),
  );

const chunk = (delta: Json, finish: string | null = null, extra: Json = {}) =>
  `data: ${JSON.stringify({
    id: 'fixture-gen-1',
    object: 'chat.completion.chunk',
    created: 1711115037,
    model: MODEL,
    provider: 'OpenAI',
    choices: [{ index: 0, delta, finish_reason: finish }],
    ...extra,
  })}\n\n`;
const usageChunk = (usage: Json) =>
  `data: ${JSON.stringify({
    id: 'fixture-gen-1',
    object: 'chat.completion.chunk',
    created: 1711115037,
    model: MODEL,
    provider: 'OpenAI',
    choices: [],
    usage,
  })}\n\n`;
const FULL_STREAM = [
  chunk({ role: 'assistant', content: '' }),
  chunk({ content: 'Hello' }),
  chunk({ content: ' world' }),
  chunk({}, 'stop'),
  usageChunk(USAGE),
  'data: [DONE]\n\n',
];
const sse = (events: string[]) =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        for (const event of events) {
          controller.enqueue(encoder.encode(event));
        }
        controller.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );

function assertBaselineRequest(request: Observed): void {
  assert.equal(request.method, 'POST');
  assert.equal(request.url, URL_);
  assert.equal(request.headers['authorization'], `Bearer ${DUMMY}`);
  assert.equal(request.headers['content-type'], 'application/json');
  assert.equal(request.headers['x-provider-api-keys'], undefined);
  assert.equal(request.body['model'], MODEL);
  assert.equal(request.body['max_tokens'], 32);
  assert.deepEqual(request.body['provider'], ROUTING);
  assert.deepEqual(request.body['usage'], { include: true });
  assert.equal(request.body['models'], undefined);
  assert.equal(request.body['plugins'], undefined);
}

const common = () =>
  ({ maxOutputTokens: 32, maxRetries: 0, abortSignal: deadline() }) as const;

test.afterEach(() => {
  assert.equal(
    unexpectedNetworkAttempts,
    0,
    'no global fetch call in any case',
  );
  assert.equal(globalThis.fetch, globalFetchSentinel);
});

// ---- isolation negatives and type compatibility -------------------------------------------------------------
test('isolation: the sentinel rejects global fetch without reaching a transport', async () => {
  await assert.rejects(
    async () => fetch('https://openrouter.ai/'),
    /UNEXPECTED_NETWORK/,
  );
  assert.equal(unexpectedNetworkAttempts, 1);
  unexpectedNetworkAttempts = 0;
  const f = model([]);
  // An unexpected extra send fails locally at the fixture; it never reaches any transport.
  await assert.rejects(
    generateText({ model: f.model, prompt: 'hi', ...common() }),
  );
  assert.equal(f.observed.length, 1);
  assert.equal(unexpectedNetworkAttempts, 0);
});

test('the native adapter is assignable to both V4 and AI SDK model types without a cast', () => {
  const f = model([]);
  const v4: LanguageModelV4 = f.model;
  const sdk: LanguageModel = f.model;
  assert.equal(v4.specificationVersion, 'v4');
  assert.equal(sdk, f.model);
  assert.equal(f.model.modelId, MODEL);
});

// ---- text ----------------------------------------------------------------------------------------------------
test('text: exact wire, normalized result, raw metadata and one send', async () => {
  const f = model([() => jsonResponse(completion('fixture answer'))]);
  const result = await generateText({
    model: f.model,
    prompt: 'hi',
    ...common(),
  });
  assert.equal(f.observed.length, 1);
  assert.equal(f.remaining(), 0);
  const [request] = f.observed;
  assert.ok(request);
  assertBaselineRequest(request);
  assert.deepEqual(request.body['messages'], [{ role: 'user', content: 'hi' }]);
  assert.notEqual(request.body['stream'], true);
  assert.equal(result.text, 'fixture answer');
  assert.equal(result.finishReason, 'stop');
  assert.equal(result.response.id, 'fixture-gen-1');
  assert.equal(result.response.modelId, MODEL);
  assert.equal(result.usage.inputTokens, 4);
  assert.equal(result.usage.outputTokens, 3);
  assert.equal(result.usage.totalTokens, 7);
  const metadata = result.providerMetadata?.['openrouter'] as Json | undefined;
  assert.equal(metadata?.['provider'], 'OpenAI');
  assert.equal(metadata?.['usage']?.cost, 0.000123);
  assert.equal(result.usage.raw?.['cost'], 0.000123);
});

// ---- structured output -----------------------------------------------------------------------------------------
test('structured: schema on the wire, exact object back; wrong type is an error with no repair', async () => {
  const output = () =>
    Output.object({ schema: z.strictObject({ answer: z.string() }) });
  const good = model([
    () =>
      jsonResponse(completion(JSON.stringify({ answer: 'fixture answer' }))),
  ]);
  const result = await generateText({
    model: good.model,
    prompt: 'hi',
    output: output(),
    ...common(),
  });
  assert.deepEqual(result.output, { answer: 'fixture answer' });
  const format = good.observed[0]?.body['response_format'];
  assert.equal(format.type, 'json_schema');
  assert.equal(format.json_schema.strict, true);
  assert.deepEqual(format.json_schema.schema.required, ['answer']);
  assert.equal(format.json_schema.schema.additionalProperties, false);
  assert.deepEqual(Object.keys(format.json_schema.schema.properties), [
    'answer',
  ]);

  const bad = model([
    () => jsonResponse(completion(JSON.stringify({ answer: 5 }))),
  ]);
  await assert.rejects(
    generateText({
      model: bad.model,
      prompt: 'hi',
      output: output(),
      ...common(),
    }),
    (error: unknown) =>
      error instanceof Error && error.name === 'AI_NoObjectGeneratedError',
  );
  assert.equal(bad.observed.length, 1, 'no repair or retry send');
});

// ---- tools ------------------------------------------------------------------------------------------------------
test('tool: two allowed rounds, one local effect and matching call/result ids', async () => {
  let effects = 0;
  const lookup = tool({
    description: 'fixture lookup',
    inputSchema: z.strictObject({ id: z.literal('item') }),
    execute: async () => {
      effects += 1;
      return 'fixture lookup';
    },
  });
  const f = model([
    () => toolCallResponse('lookup', '{"id":"item"}'),
    () => jsonResponse(completion('done')),
  ]);
  const result = await generateText({
    model: f.model,
    prompt: 'hi',
    tools: { lookup },
    stopWhen: isStepCount(2),
    ...common(),
  });
  assert.equal(result.text, 'done');
  assert.equal(result.steps.length, 2);
  assert.equal(effects, 1);
  assert.equal(f.observed.length, 2);
  const tools = f.observed[0]?.body['tools'];
  assert.equal(tools.length, 1);
  assert.equal(tools[0].type, 'function');
  assert.equal(tools[0].function.name, 'lookup');
  assert.deepEqual(tools[0].function.parameters.required, ['id']);
  assert.equal(tools[0].function.parameters.additionalProperties, false);
  const messages = f.observed[1]?.body['messages'] as Json[];
  assert.equal(messages[1]?.['tool_calls'][0].id, 'call-fixture');
  assert.equal(messages[2]?.['role'], 'tool');
  assert.equal(messages[2]?.['tool_call_id'], 'call-fixture');
  assert.equal(messages[2]?.['content'], 'fixture lookup');
});

test('tool: invalid arguments and an unknown tool cause zero effects and one send', async () => {
  for (const [name, args] of [
    ['lookup', '{"id":"bad"}'],
    ['unknown', '{"id":"item"}'],
  ] as const) {
    let effects = 0;
    const lookup = tool({
      description: 'fixture lookup',
      inputSchema: z.strictObject({ id: z.literal('item') }),
      execute: async () => {
        effects += 1;
        return 'x';
      },
    });
    const f = model([() => toolCallResponse(name, args)]);
    const result = await generateText({
      model: f.model,
      prompt: 'hi',
      tools: { lookup },
      stopWhen: isStepCount(1),
      ...common(),
    });
    assert.equal(effects, 0, name);
    assert.equal(f.observed.length, 1, name);
    assert.ok(
      result.content.some((part) => part.type === 'tool-error'),
      `${name} is an error part, not a success`,
    );
  }
});

// ---- streaming ---------------------------------------------------------------------------------------------------
async function collect(stream: ReturnType<typeof streamText>) {
  const parts: Json[] = [];
  for await (const part of stream.fullStream) {
    parts.push(part as unknown as Json);
  }
  return parts;
}

test('strict streaming: usage requested on the wire, ordered deltas, terminal and exact usage', async () => {
  const f = model([() => sse(FULL_STREAM)]);
  const parts = await collect(
    streamText({ model: f.model, prompt: 'hi', ...common() }),
  );
  const [request] = f.observed;
  assert.ok(request);
  assertBaselineRequest(request);
  assert.equal(request.body['stream'], true);
  assert.deepEqual(request.body['stream_options'], { include_usage: true });
  assert.deepEqual(
    parts.filter((p) => p['type'] === 'text-delta').map((p) => p['text']),
    ['Hello', ' world'],
  );
  const finish = parts.find((p) => p['type'] === 'finish');
  assert.equal(finish?.['finishReason'], 'stop');
  assert.equal(finish?.['totalUsage'].inputTokens, 4);
  assert.equal(finish?.['totalUsage'].outputTokens, 3);
  assert.equal(finish?.['totalUsage'].raw.cost, 0.000123);
  assert.equal(f.observed.length, 1);
});

test('default compatible diagnostic: the stream request omits stream_options.include_usage', async () => {
  const f = model([() => sse(FULL_STREAM)], { compatibility: null });
  await collect(streamText({ model: f.model, prompt: 'hi', ...common() }));
  assert.equal(f.observed[0]?.body['stream'], true);
  assert.equal(
    f.observed[0]?.body['stream_options'],
    undefined,
    'usage inclusion is not requested without strict compatibility',
  );
});

test('truncated stream: EOF before terminal and usage is never a stop, and raw usage is absent', async () => {
  const f = model([() => sse(FULL_STREAM.slice(0, 2))]);
  const parts = await collect(
    streamText({
      model: f.model,
      prompt: 'hi',
      onError: () => undefined,
      ...common(),
    }),
  );
  const finish = parts.find((p) => p['type'] === 'finish');
  assert.notEqual(finish?.['finishReason'], 'stop');
  assert.equal(
    finish?.['totalUsage'].raw,
    undefined,
    'no raw usage evidence for an interrupted stream',
  );
  assert.equal(f.observed.length, 1);
});

test('abort while consuming the first delta ends bounded, observes the signal and does not retry', async () => {
  const controller = new AbortController();
  let requestSignal: AbortSignal | undefined;
  const f = model([
    (_request, observed) => {
      requestSignal = observed.signal;
      return new Response(
        new ReadableStream<Uint8Array>({
          start(stream) {
            const encoder = new TextEncoder();
            stream.enqueue(
              encoder.encode(chunk({ role: 'assistant', content: '' })),
            );
            stream.enqueue(encoder.encode(chunk({ content: 'Hello' })));
            observed.signal.addEventListener('abort', () => {
              try {
                stream.error(new Error('fixture aborted'));
              } catch {
                // already closed
              }
            });
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      );
    },
  ]);
  const result = streamText({
    model: f.model,
    prompt: 'hi',
    maxOutputTokens: 32,
    maxRetries: 0,
    abortSignal: AbortSignal.any([controller.signal, deadline()]),
    onError: () => undefined,
  });
  const seen: string[] = [];
  try {
    for await (const part of result.fullStream) {
      seen.push(part.type);
      if (part.type === 'text-delta') {
        controller.abort();
      }
    }
  } catch {
    // an aborted stream may throw; it must not be a success
  }
  assert.ok(seen.includes('text-delta'));
  assert.ok(!seen.includes('finish') || (await result.finishReason) !== 'stop');
  assert.equal(requestSignal?.aborted, true);
  assert.equal(f.observed.length, 1);
});

test('pre-aborted call: the SDK still invokes fetch once with an aborted signal; the transport must refuse it', async () => {
  const f = model([
    (_request, observed) => {
      // A real fetch rejects an already-aborted request; the fixture does the same.
      assert.equal(
        observed.signal.aborted,
        true,
        'the aborted signal reaches the transport',
      );
      throw new DOMException('aborted', 'AbortError');
    },
  ]);
  await assert.rejects(
    generateText({
      model: f.model,
      prompt: 'hi',
      maxOutputTokens: 32,
      maxRetries: 0,
      abortSignal: AbortSignal.abort(),
    }),
  );
  assert.equal(
    f.observed.length,
    1,
    'diagnostic: no retry or fallback after the abort',
  );
});

// ---- adverse outcomes --------------------------------------------------------------------------------------------
test('HTTP failures and invalid payloads are errors with exactly one send', async () => {
  const cases: Array<[string, () => Response, string]> = [
    [
      '429',
      () => jsonResponse({ error: { message: 'rate', code: 429 } }, 429),
      'AI_APICallError',
    ],
    [
      '500',
      () => jsonResponse({ error: { message: 'boom', code: 500 } }, 500),
      'AI_APICallError',
    ],
    [
      '200 with error payload',
      () => jsonResponse({ error: { message: 'upstream', code: 502 } }),
      'AI_APICallError',
    ],
    [
      'malformed JSON',
      () =>
        new Response('{nope', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      'AI_APICallError',
    ],
    [
      'no choices',
      () =>
        jsonResponse({
          id: 'x',
          object: 'chat.completion',
          created: 1,
          model: MODEL,
          choices: [],
        }),
      'AI_NoContentGeneratedError',
    ],
  ];
  for (const [label, response, errorName] of cases) {
    const f = model([response]);
    await assert.rejects(
      generateText({ model: f.model, prompt: 'hi', ...common() }),
      (error: unknown) => error instanceof Error && error.name === errorName,
      label,
    );
    assert.equal(f.observed.length, 1, label);
    assert.equal(f.remaining(), 0, label);
  }
});

test('missing versus explicit-zero usage: the SDK normalizes an absent usage object to zeros, with no raw evidence', async () => {
  const missing = model([() => jsonResponse(completion('x', { usage: null }))]);
  const absent = await generateText({
    model: missing.model,
    prompt: 'hi',
    ...common(),
  });
  assert.equal(
    absent.usage.raw,
    undefined,
    'raw usage absent when the provider sent none',
  );
  assert.equal(
    absent.usage.totalTokens,
    0,
    'diagnostic: normalized zero is not proof of zero charge',
  );
  assert.equal(
    (absent.providerMetadata?.['openrouter'] as Json | undefined)?.['usage']
      ?.cost,
    undefined,
  );

  const zero = model([
    () => jsonResponse(completion('x', { usage: ZERO_USAGE })),
  ]);
  const explicit = await generateText({
    model: zero.model,
    prompt: 'hi',
    ...common(),
  });
  assert.deepEqual(
    explicit.usage.raw,
    ZERO_USAGE,
    'explicit provider zero preserved in raw facts',
  );
  assert.equal(
    (explicit.providerMetadata?.['openrouter'] as Json | undefined)?.['usage']
      ?.cost,
    0,
  );
});

// ---- caller overrides (diagnostic; the fixture refuses the request) --------------------------------------------------
test('override diagnostic: providerOptions and headers change the serialized request and are refused locally', async () => {
  const refuse: Step = () => {
    throw new Error('FIXTURE_REFUSED');
  };
  const partial = model([refuse]);
  await assert.rejects(
    generateText({
      model: partial.model,
      prompt: 'hi',
      providerOptions: {
        openrouter: {
          model: 'other/model',
          provider: { allow_fallbacks: true },
        },
      },
      headers: { Authorization: 'Bearer fixture-override' },
      ...common(),
    }),
  );
  assert.equal(partial.observed.length, 1);
  assert.equal(
    partial.observed[0]?.body['model'],
    'other/model',
    'caller option replaces the pinned model',
  );
  assert.deepEqual(
    partial.observed[0]?.body['provider'],
    { allow_fallbacks: true },
    'caller routing replaces pinned routing',
  );
  assert.equal(
    partial.observed[0]?.headers['authorization'],
    'Bearer fixture-override',
  );

  const empty = model([refuse]);
  await assert.rejects(
    generateText({
      model: empty.model,
      prompt: 'hi',
      providerOptions: { openrouter: { provider: {} } },
      ...common(),
    }),
  );
  assert.deepEqual(
    empty.observed[0]?.body['provider'],
    {},
    'an empty provider object clears pinned routing',
  );
});

test('an unexpected fixture request shape is rejected locally', async () => {
  const f = model([
    (_request, observed) => {
      assert.equal(observed.url, `${BASE}/not-the-chat-endpoint`);
      return jsonResponse(completion('x'));
    },
  ]);
  await assert.rejects(
    generateText({ model: f.model, prompt: 'hi', ...common() }),
  );
  assert.equal(f.observed.length, 1);
});
