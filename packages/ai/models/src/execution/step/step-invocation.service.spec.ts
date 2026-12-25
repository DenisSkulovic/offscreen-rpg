// Specification tests of one step (MOD-6 to MOD-37), over the real provider client, transport and AI SDK adapter
// against the synthetic provider. Native calls that throw, hang or never ask the permit, which the adapter cannot be
// made to do, come from a replaced provider client. Nothing here reaches a network.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { onTestFinished, test, vi } from 'vitest';
import {
  answer,
  call,
  CAPS,
  completion,
  exchanges,
  GENERATION_ID,
  KEY,
  MODEL,
  must,
  posts,
  reads,
  sse,
  USAGE,
} from '../../../test/fixtures/provider.js';
import {
  finalRequest,
  providerClient,
  stalledStream,
  stepRequest,
} from '../../../test/fixtures/step.js';
import { Output, type TextStreamPart, type ToolSet } from 'ai';
import { z } from 'zod';
import type {
  ProviderModelClient,
  StepStreamReader,
  StreamHooks,
} from './provider-model.client.js';
import { StepInvocationService } from './step-invocation.service.js';
import type { InvokeContext, StepOutcome, StepRequest } from './step.types.js';
import type { StreamGuardCaps } from './stream-guard.types.js';

const CLEANUP_MS = 300;
const provider = providerClient();
const invokerWith = (caps: StreamGuardCaps = CAPS) =>
  new StepInvocationService(provider, caps, CLEANUP_MS, undefined);
const invoker = invokerWith();

const context = (over: Partial<InvokeContext> = {}): InvokeContext => ({
  deadlineAt: Date.now() + 10_000,
  consume: () => true,
  ...over,
});
const invoke = (
  request: StepRequest = stepRequest(),
  over: Partial<InvokeContext> = {},
): Promise<StepOutcome> => invoker.invoke(request, context(over));
const kind = (outcome: StepOutcome) => outcome.result.kind;
const notAccepted = (outcome: StepOutcome) => {
  assert.ok(
    kind(outcome) !== 'answer' && kind(outcome) !== 'proposals',
    JSON.stringify(outcome.result),
  );
};
const toolCalls = (...calls: ReturnType<typeof call>[]) =>
  completion(null, {
    finish: 'tool_calls',
    message: { tool_calls: calls },
  });
const readCall = () => toolCalls(call('c1', 'read_record', '{"id":"a"}'));
const object = Output.object({ schema: z.strictObject({ label: z.string() }) });
const serverError = () =>
  new Response('{"error":{"message":"x"}}', { status: 500 });

/** Lets the stream work already queued run; no clock. */
const settle = async () => {
  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};
/** Mocked setTimeout and Date: deadlines and cleanup bounds pass only when told to. */
function virtualTime() {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'Date'],
    now: Date.now(),
  });
  onTestFinished(() => void vi.useRealTimers());
  return async (ms: number) => {
    await settle();
    vi.advanceTimersByTime(ms);
    await settle();
  };
}

test('MOD-7 MOD-47: prepareWire answers the bytes invoke sends, with their digest and size, and sends nothing', async () => {
  answer(() => completion('hello'));
  const prepared = await invoker.prepareWire(stepRequest());
  assert.equal(exchanges.length, 0);
  assert.equal(prepared.size, prepared.bytes.byteLength);
  assert.equal(
    prepared.sha256,
    createHash('sha256').update(prepared.bytes).digest('hex'),
  );
  const permitted: Uint8Array[] = [];
  await invoke(stepRequest(), {
    consume: (bytes) => (permitted.push(bytes), true),
  });
  assert.deepEqual(permitted, [prepared.bytes]);
});

test('MOD-33 MOD-79: a step invoker offers exactly prepareWire and invoke', () => {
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

test('MOD-6: the live credential is sent in the Authorization header only', async () => {
  answer(() => completion('hello'));
  await invoke();
  assert.equal(exchanges.length, 1);
  for (const exchange of exchanges) {
    assert.equal(exchange.headers.get('authorization'), `Bearer ${KEY}`);
    assert.equal(Buffer.from(exchange.body).toString().includes(KEY), false);
  }
});

test('MOD-11: every kind of failure makes exactly one send, and logs neither prompt nor credential', async () => {
  const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
    (level) => vi.spyOn(console, level).mockImplementation(() => undefined),
  );
  const truncated = async () => {
    const body = await sse([
      {
        id: GENERATION_ID,
        choices: [{ index: 0, delta: { content: 'par' } }],
      },
    ]).text();
    return new Response(body.replace('data: [DONE]\n\n', ''), {
      headers: { 'content-type': 'text/event-stream' },
    });
  };
  for (const [name, respond] of [
    ['http 500', serverError],
    ['truncated', truncated],
    ['in-band error', () => sse([{ error: { message: 'boom', code: 500 } }])],
    ['not a stream', () => new Response('nope')],
  ] as const) {
    answer(respond);
    const outcome = await invoke();
    notAccepted(outcome);
    assert.equal(posts().length, 1, name);
  }
  for (const method of logged) {
    assert.equal(method.mock.calls.length, 0);
  }
});

test('MOD-12 MOD-35 MOD-51 MOD-52: stop with text is an answer; with an output specification the parsed object; a bad object fails', async () => {
  answer(() => completion('hello there'));
  const text = await invoke();
  assert.ok(text.result.kind === 'answer');
  assert.equal(text.result.text, 'hello there');

  answer(() => completion('{"label":"ok"}'));
  const parsed = await invoke(finalRequest({ output: object }));
  assert.ok(parsed.result.kind === 'answer');
  assert.deepEqual(parsed.result.object, { label: 'ok' });
  assert.equal(posts().length, 1);

  answer(() => completion('{"label":7}'));
  const bad = await invoke(finalRequest({ output: object }));
  assert.equal(kind(bad), 'failed');
  assert.ok(bad.possiblySent);
  assert.equal(posts().length, 1);
});

test('MOD-13 MOD-15 MOD-35: tool-calls become proposals in native order with the native response messages', async () => {
  answer(() =>
    toolCalls(
      call('c1', 'read_record', '{"id":"a"}'),
      call('c2', 'write_note', '{"text":"b"}'),
    ),
  );
  const outcome = await invoke();
  assert.ok(outcome.result.kind === 'proposals');
  assert.deepEqual(outcome.result.calls, [
    { toolCallId: 'c1', toolName: 'read_record', input: { id: 'a' } },
    { toolCallId: 'c2', toolName: 'write_note', input: { text: 'b' } },
  ]);
  assert.equal(outcome.result.responseMessages.length, 1);
  assert.equal(posts().length, 1);
});

test('MOD-13 MOD-54: a call to a tool not offered, or with input its schema refuses, is a proposal for the caller to refuse', async () => {
  for (const [name, args, input] of [
    ['nope', '{"id":"a"}', { id: 'a' }],
    ['read_record', '{"id":1}', { id: 1 }],
  ] as const) {
    answer(() => toolCalls(call('c1', name, args)));
    const outcome = await invoke();
    assert.ok(outcome.result.kind === 'proposals');
    assert.deepEqual(outcome.result.calls, [
      { toolCallId: 'c1', toolName: name, input },
    ]);
    assert.equal(outcome.result.responseMessages.length, 1);
  }
});

test('MOD-13 MOD-55: a call in a step without tools is never accepted', async () => {
  answer(readCall);
  notAccepted(await invoke(finalRequest()));
  assert.equal(posts().length, 1);
});

test('MOD-14: other finishes, an empty answer and calls on stop fail the step', async () => {
  for (const finish of ['length', 'content_filter']) {
    answer(() => completion('partial', { finish }));
    assert.equal(kind(await invoke()), 'failed', finish);
  }
  answer(() => completion(''));
  assert.equal(kind(await invoke()), 'failed');
  answer(() =>
    completion(null, {
      finish: 'stop',
      message: { tool_calls: [call('c1', 'read_record', '{"id":"a"}')] },
    }),
  );
  notAccepted(await invoke());
});

test('MOD-14: content other than text, reasoning and tool calls fails the step', async () => {
  answer(() =>
    sse([
      {
        id: GENERATION_ID,
        model: MODEL,
        choices: [
          {
            index: 0,
            delta: {
              role: 'assistant',
              content: 'see',
              annotations: [
                {
                  type: 'url_citation',
                  url_citation: {
                    url: 'https://example.invalid',
                    title: 't',
                    start_index: 0,
                    end_index: 1,
                  },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      },
      {
        id: GENERATION_ID,
        model: MODEL,
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: USAGE,
      },
    ]),
  );
  notAccepted(await invoke());
});

test('MOD-15: nonempty reasoning details fail the step as unsupported continuation state', async () => {
  answer(() =>
    completion(null, {
      finish: 'tool_calls',
      message: {
        reasoning_details: [
          { type: 'reasoning.text', text: 'thinking', format: 'unknown' },
        ],
        tool_calls: [call('c1', 'read_record', '{"id":"a"}')],
      },
    }),
  );
  const { result } = await invoke();
  assert.deepEqual(result, {
    kind: 'failed',
    code: 'unsupported-continuation-state',
  });
});

test('MOD-16 MOD-17 MOD-35 MOD-57: an aborted signal cancels and a passed deadline refuses, before the permit is asked', async () => {
  answer(() => completion('hello'));
  let asked = 0;
  const consume = () => ((asked += 1), true);
  const cancelled = await invoke(
    stepRequest({ abortSignal: AbortSignal.abort() }),
    { consume },
  );
  assert.equal(kind(cancelled), 'cancelled');
  const late = await invoke(stepRequest(), {
    consume,
    deadlineAt: Date.now() - 1,
  });
  assert.equal(kind(late), 'refused');
  for (const outcome of [cancelled, late]) {
    assert.equal(outcome.possiblySent, false);
    assert.equal(outcome.evidence, undefined);
  }
  assert.equal(asked, 0);
  assert.equal(exchanges.length, 0);
});

test('MOD-16 MOD-58: an abort or a deadline during the stream is never accepted', async () => {
  const controller = new AbortController();
  answer(() =>
    stalledStream({
      onRead: () => {
        controller.abort();
      },
    }),
  );
  const aborted = await invoke(stepRequest({ abortSignal: controller.signal }));
  notAccepted(aborted);
  assert.equal(aborted.possiblySent, true);

  const pass = virtualTime();
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  answer(async () => (await released, completion('too late')));
  const pending = invoke(stepRequest(), { deadlineAt: Date.now() + 150 });
  await pass(150);
  release();
  await pass(CLEANUP_MS);
  notAccepted(await pending);
  assert.equal(posts().length, 1);
});

test('MOD-17 MOD-43: a refused permit is proven unsent; a send that failed is possibly sent', async () => {
  answer(() => completion('hello'));
  const refused = await invoke(stepRequest(), { consume: () => false });
  assert.equal(kind(refused), 'refused');
  assert.equal(refused.possiblySent, false);
  assert.equal(exchanges.length, 0);

  answer(serverError);
  assert.equal((await invoke()).possiblySent, true);
});

test('MOD-18 MOD-19 MOD-59: a failed send is unknown; a reply without usage is accepted with absent counts; an explicit zero is known', async () => {
  answer(() => completion('hello', { usage: null }));
  const missing = await invoke();
  assert.equal(kind(missing), 'answer');
  assert.deepEqual(missing.evidence?.usage, {});

  answer(serverError);
  assert.equal(kind(await invoke()), 'unknown');

  answer(() =>
    completion('hello', {
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    }),
  );
  const zero = await invoke();
  assert.equal(kind(zero), 'answer');
  assert.deepEqual(zero.evidence?.usage, { input: 0, output: 0 });
});

test('MOD-20: the header effect id reaches the port once, before any text, and is the outcome id', async () => {
  const events: string[] = [];
  answer(() =>
    completion('hello', { headers: { 'x-generation-id': GENERATION_ID } }),
  );
  const outcome = await invoke(stepRequest(), {
    onEffectId: (id) => void events.push(`id:${id}`),
    preview: (text) => Promise.resolve(events.push(`text:${text}`)),
  });
  await settle();
  assert.deepEqual(events, [`id:${GENERATION_ID}`, 'text:hello']);
  assert.deepEqual(outcome.evidence?.effectIds, [GENERATION_ID]);
});

test('MOD-20 MOD-62: a port that never settles or throws does not change the step', async () => {
  answer(() => completion('hello'));
  const plain = await invoke();
  for (const onEffectId of [
    () => new Promise<void>(() => undefined),
    () => {
      throw new Error('x');
    },
  ]) {
    answer(() => completion('hello'));
    assert.deepEqual(await invoke(stepRequest(), { onEffectId }), plain);
  }
});

test('MOD-19 MOD-21 MOD-37 MOD-71 MOD-88: the evidence and the answer carry what the reply stated, and no record is read', async () => {
  answer(() => completion('hello'));
  const outcome = await invoke();
  assert.deepEqual(outcome.evidence, {
    cost: '0.000123',
    effectIds: [GENERATION_ID],
    usage: { input: 4, output: 3 },
    finishReason: 'stop',
  });
  assert.ok(outcome.result.kind === 'answer');
  assert.deepEqual(outcome.result.usage, { inputTokens: 4, outputTokens: 3 });
  assert.equal(posts().length, 1);
  assert.equal(reads().length, 0);
});

test('MOD-21: a refused response states its status', async () => {
  answer(() => new Response('{"error":{"message":"x"}}', { status: 429 }));
  const { evidence } = await invoke();
  assert.deepEqual(evidence, { status: 429, effectIds: [], usage: {} });
});

test('MOD-21 MOD-61: a second, different effect id is listed and only the first is reported early', async () => {
  answer(() =>
    completion('hello', { headers: { 'x-generation-id': 'gen-header' } }),
  );
  const ids: string[] = [];
  const outcome = await invoke(stepRequest(), {
    onEffectId: (id) => void ids.push(id),
  });
  assert.deepEqual(outcome.evidence?.effectIds, ['gen-header', GENERATION_ID]);
  assert.deepEqual(ids, ['gen-header']);
});

test('MOD-27: an outcome is plain data without the credential or the prompt', async () => {
  answer(readCall);
  const outcome = await invoke();
  assert.deepEqual(structuredClone(outcome), outcome);
  assert.equal(JSON.stringify(outcome).includes(KEY), false);
  assert.equal(JSON.stringify(outcome).includes('Be brief.'), false);
});

const factsOf = (evidence: object | undefined) => {
  assert.ok(evidence !== undefined);
  return Object.fromEntries(
    Object.entries(evidence).filter(([key]) => key !== 'finishReason'),
  );
};

test('MOD-36: the supplier facts are given whether the output is valid, invalid or refused', async () => {
  const facts = {
    cost: '0.000123',
    effectIds: [GENERATION_ID],
    usage: { input: 4, output: 3 },
  };
  for (const [name, respond, request, expected] of [
    ['valid answer', () => completion('hello'), stepRequest(), 'answer'],
    [
      'invalid object',
      () => completion('{"label":7}'),
      finalRequest({ output: object }),
      'failed',
    ],
    ['empty answer', () => completion(''), stepRequest(), 'failed'],
    [
      'unknown tool',
      () => toolCalls(call('c1', 'nope', '{}')),
      stepRequest(),
      'proposals',
    ],
    [
      'invalid input',
      () => toolCalls(call('c1', 'read_record', '{"id":1}')),
      stepRequest(),
      'proposals',
    ],
  ] as const) {
    answer(respond);
    const outcome = await invoke(request);
    assert.equal(kind(outcome), expected, name);
    assert.deepEqual(factsOf(outcome.evidence), facts, name);
  }
});

test('MOD-36: a step cancelled after its effect id is seen keeps the id', async () => {
  const controller = new AbortController();
  answer(() => {
    const body = new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(new TextEncoder().encode(': waiting\n\n'));
      },
      pull() {
        controller.abort();
      },
    });
    return new Response(body, {
      headers: {
        'content-type': 'text/event-stream',
        'x-generation-id': GENERATION_ID,
      },
    });
  });
  const outcome = await invoke(stepRequest({ abortSignal: controller.signal }));
  assert.equal(kind(outcome), 'unknown');
  assert.deepEqual(outcome.evidence?.effectIds, [GENERATION_ID]);
});

test('MOD-36 MOD-76: the outcome carries no financial authority, only plain facts', async () => {
  answer(() => completion('hello'));
  const outcome = await invoke();
  assert.deepEqual(Object.keys(outcome).sort(), [
    'cleanup',
    'evidence',
    'possiblySent',
    'result',
  ]);
  assert.deepEqual(Object.keys(must(outcome.evidence)).sort(), [
    'cost',
    'effectIds',
    'finishReason',
    'usage',
  ]);
});

test('MOD-35: the step module graph holds no financial port', () => {
  const root = new URL('../', import.meta.url);
  const seen = new Set<string>();
  const walk = (file: URL): void => {
    if (seen.has(file.href)) {
      return;
    }
    seen.add(file.href);
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(
      source,
      /reserveAttempt|authorizeDispatch|settleAttempt/u,
      file.href,
    );
    for (const [, next] of source.matchAll(
      /from '(\.{1,2}\/[\w./-]+)\.js'/gu,
    )) {
      walk(new URL(`${String(next)}.ts`, file));
    }
  };
  walk(new URL('models.module.ts', root));
  assert.ok(
    seen.has(new URL('step/step-invocation.service.ts', root).href) &&
      seen.has(new URL('step/step-outcome.rules.ts', root).href),
  );
});

test('MOD-29: each stream cap stops the stream, once, and the result is not accepted', async () => {
  // An SSE comment adds raw bytes and nothing else, so the raw cap can trip on its own.
  const padded = async () => {
    const body = await (await completion('hello')).text();
    return new Response(`: ${'x'.repeat(5_000)}\n\n${body}`, {
      headers: { 'content-type': 'text/event-stream' },
    });
  };
  const fits = {
    events: 64,
    textUnits: 5,
    metadataBytes: 4_096,
    rawBytes: 8_192,
  };
  answer(padded);
  assert.equal(
    kind(await invokerWith(fits).invoke(stepRequest(), context())),
    'answer',
  );
  for (const caps of [
    { ...fits, events: 3 },
    { ...fits, textUnits: 4 },
    { ...fits, metadataBytes: 64 },
    { ...fits, rawBytes: 4_096 },
  ]) {
    answer(padded);
    notAccepted(await invokerWith(caps).invoke(stepRequest(), context()));
    assert.equal(posts().length, 1, JSON.stringify(caps));
  }
});

test('MOD-30 MOD-80: a stopped step returns within the cleanup bound though its body never acknowledges cancellation', async () => {
  const pass = virtualTime();
  const controller = new AbortController();
  answer(() =>
    stalledStream({
      cancel: 'never',
      onRead: () => {
        controller.abort();
      },
    }),
  );
  const pending = invoke(stepRequest({ abortSignal: controller.signal }));
  await pass(CLEANUP_MS);
  notAccepted(await pending);
});

test('MOD-32 MOD-85 MOD-86: preview gets the text, never reasoning, and a stalled or failing publisher changes nothing', async () => {
  virtualTime();
  const chunk = (delta: object, finish: string | null) => ({
    id: GENERATION_ID,
    model: MODEL,
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  const reasoningThenText = () =>
    sse([
      chunk(
        {
          role: 'assistant',
          reasoning: 'secret',
          reasoning_details: [{ type: 'reasoning.text', text: 'secret' }],
        },
        null,
      ),
      chunk({ content: 'hel' }, null),
      { ...chunk({ content: 'lo' }, 'stop'), usage: USAGE },
    ]);
  answer(reasoningThenText);
  const seen: string[] = [];
  const reference = await invoke(stepRequest(), {
    preview: (text) => Promise.resolve(seen.push(text)),
  });
  await settle();
  assert.deepEqual(seen, ['hel', 'lo']);

  for (const preview of [
    () => new Promise<void>(() => undefined),
    () => Promise.reject(new Error('broker down')),
    () => Promise.resolve(false),
  ]) {
    answer(reasoningThenText);
    assert.deepEqual(await invoke(stepRequest(), { preview }), reference);
  }
});

test('MOD-32 MOD-82: preview gets each tool call’s input as it arrives, between two pieces that name the tool', async () => {
  virtualTime();
  const chunk = (delta: object, finish: string | null) => ({
    id: GENERATION_ID,
    model: MODEL,
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  const call = (part: object) => ({ tool_calls: [{ index: 0, ...part }] });
  answer(() =>
    sse([
      chunk({ role: 'assistant', content: 'Here.' }, null),
      chunk(
        call({
          id: 'call-1',
          type: 'function',
          function: { name: 'submit', arguments: '{"text":' },
        }),
        null,
      ),
      {
        ...chunk(call({ function: { arguments: '"Bells."}' } }), 'tool_calls'),
        usage: USAGE,
      },
    ]),
  );
  const seen: string[] = [];
  await invoke(stepRequest(), {
    preview: (text) => Promise.resolve(seen.push(text)),
  });
  await settle();
  assert.deepEqual(seen, [
    'Here.',
    '\n[tool submit]\n',
    '{"text":',
    '"Bells."}',
    '\n[/tool]\n',
  ]);
});

// ---- a replaced provider client -----------------------------------------------------------------------------------

type Stream = (
  hooks: StreamHooks,
  signal: AbortSignal,
  caller: AbortController,
) => StepStreamReader;
/** A stream reader answering each read with the next part, or closing. */
const reader = (
  next: () => Promise<TextStreamPart<ToolSet> | undefined>,
): StepStreamReader =>
  new ReadableStream<TextStreamPart<ToolSet>>(
    {
      async pull(controller) {
        const part = await next();
        if (part === undefined) {
          controller.close();
        } else {
          controller.enqueue(part);
        }
      },
    },
    { highWaterMark: 0 },
  ).getReader();
const replaced = (
  openStream: ProviderModelClient['openStream'],
  cleanupMs = 2_000,
) =>
  new StepInvocationService(
    { openStream, captureWire: () => Promise.reject(new Error('unused')) },
    CAPS,
    cleanupMs,
    { chunkMs: 9 },
  );
/** Reports the SDK's completed step of a plain answer to the stream's hook. */
const complete = (hooks: StreamHooks, text: string): void => {
  assert.ok(hooks.onStepEnd);
  Reflect.apply(hooks.onStepEnd, undefined, [
    {
      finishReason: 'stop',
      text,
      toolCalls: [],
      content: [{ type: 'text', text }],
      response: { messages: [{ role: 'assistant', content: text }] },
      usage: { totalTokens: 5 },
    },
  ]);
};
const ended = () => Promise.resolve(undefined);
const answered = (hooks: StreamHooks, text = 'late') => {
  complete(hooks, text);
  return reader(ended);
};

/** An output whose parsing never ends, so the native call never does. */
const unparsed = {
  ...Output.text(),
  parseCompleteOutput: () => new Promise<never>(() => undefined),
};

/** One step whose stream asks the permit and then answers as scripted; `sends` counts the streams. */
function step(
  stream: Stream,
  { deadlineIn = 10_000, preview = false, hangs = false } = {},
) {
  const caller = new AbortController();
  const run = {
    caller,
    sends: 0,
    timeouts: [] as unknown[],
    published: [] as string[],
    release: (): void => undefined,
  };
  const service = replaced((request, ports, _guard, hooks) => {
    run.sends += 1;
    run.timeouts.push(hooks.timeout);
    ports.consume(new Uint8Array(1));
    return stream(hooks, request.abortSignal, caller);
  });
  const outcome = service.invoke(
    stepRequest({
      abortSignal: caller.signal,
      ...(hangs && { output: unparsed }),
    }),
    context({
      deadlineAt: Date.now() + deadlineIn,
      ...(preview && {
        preview: (text) => {
          run.published.push(text);
          return new Promise<void>((resolve) => {
            run.release = resolve;
          });
        },
      }),
    }),
  );
  return Object.assign(run, { outcome });
}

test('MOD-30: the configured stall bounds go with the stream', async () => {
  const run = step((hooks) => answered(hooks));
  await run.outcome;
  assert.deepEqual(run.timeouts, [{ chunkMs: 9 }]);
});

test('MOD-18: a native call that threw is unknown', async () => {
  const run = step(() => {
    throw new Error('x');
  });
  const outcome = await run.outcome;
  assert.equal(run.sends, 1);
  assert.equal(outcome.possiblySent, true);
  assert.deepEqual(outcome.result, { kind: 'unknown', code: 'native-threw' });
});

const onAbort: Stream = (hooks, signal) =>
  reader(
    () =>
      new Promise((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            complete(hooks, 'late');
            resolve(undefined);
          },
          { once: true },
        );
      }),
  );

test('MOD-16 MOD-56 MOD-58: the step stops at its deadline, not before, and an answer completed by the stop is not accepted', async () => {
  const pass = virtualTime();
  let returned = false;
  const run = step(onAbort, { deadlineIn: 5_000 });
  run.outcome.then(
    () => (returned = true),
    () => undefined,
  );
  await pass(4_999);
  assert.equal(returned, false);
  await pass(1);
  assert.equal(run.sends, 1);
  assert.deepEqual((await run.outcome).result, {
    kind: 'failed',
    code: 'deadline-exhausted',
  });
});

test('MOD-16 MOD-58: an answer completed by the abort is cancelled, also when the deadline has passed as well', async () => {
  virtualTime();
  const cancelled = { kind: 'cancelled', code: 'caller-abort' };
  const early = step(
    (hooks, _signal, caller) => (caller.abort(), answered(hooks)),
  );
  assert.deepEqual((await early.outcome).result, cancelled);
  const both = step(onAbort, { deadlineIn: 5_000 });
  await settle();
  both.caller.abort();
  vi.advanceTimersByTime(5_000);
  assert.deepEqual((await both.outcome).result, cancelled);
});

test('MOD-30: a native call that ignores the stop is unknown exactly at the cleanup bound', async () => {
  const pass = virtualTime();
  let returned = false;
  const run = step(
    (hooks, _signal, caller) => (caller.abort(), answered(hooks)),
    { hangs: true },
  );
  run.outcome.then(
    () => (returned = true),
    () => undefined,
  );
  await pass(1_999);
  assert.equal(returned, false);
  await pass(1);
  const outcome = await run.outcome;
  assert.deepEqual(outcome.result, { kind: 'unknown', code: 'native-hung' });
  assert.equal(outcome.cleanup, 'unconfirmed');
});

test('MOD-17: a native call that ends without asking the permit is proven unsent, whatever ended it', async () => {
  const unasked = async (abort: boolean) => {
    const caller = new AbortController();
    const outcome = await replaced((_request, _ports, _guard, hooks) => {
      if (abort) {
        caller.abort();
      }
      return answered(hooks, 'x');
    }).invoke(finalRequest({ abortSignal: caller.signal }), context());
    assert.equal(outcome.possiblySent, false);
    assert.equal(outcome.evidence, undefined);
    return outcome.result.kind;
  };
  assert.equal(await unasked(false), 'refused');
  assert.equal(await unasked(true), 'cancelled');
});

/** A stream of text deltas that lets the preview's publisher take the first before the rest arrive. */
const deltas =
  (texts: readonly string[]): Stream =>
  (hooks) => {
    let at = 0;
    return reader(async () => {
      if (at === 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      const text = texts[at++];
      if (text !== undefined) {
        return { type: 'text-delta', id: '1', text };
      }
      complete(hooks, 'x');
      return undefined;
    });
  };

/** The texts published when the stalled publisher is released `after` ms later. */
async function publishedAfter(texts: readonly string[], after: number) {
  const pass = virtualTime();
  const run = step(deltas(texts), { preview: true });
  await run.outcome;
  await pass(after);
  let before = -1;
  while (run.published.length !== before) {
    before = run.published.length;
    run.release();
    await new Promise((resolve) => setImmediate(resolve));
  }
  return run.published.length;
}

const many = (count: number) => Array.from({ length: count }, () => 'a');

test('MOD-32: 1024 text deltas may wait for the publisher', async () => {
  assert.equal(await publishedAfter(many(1025), 0), 1025);
});

test('MOD-32 MOD-84: one more waiting delta turns preview off', async () => {
  assert.equal(await publishedAfter(many(1026), 0), 1);
});

test('MOD-32: 256 KiB of text may wait and not a byte more', async () => {
  assert.equal(await publishedAfter(['a', 'x'.repeat(262_143), 'y'], 0), 3);
  vi.useRealTimers();
  assert.equal(await publishedAfter(['a', 'x'.repeat(262_144), 'y'], 0), 1);
});

test('MOD-32 MOD-87: the preview is drained for one second after the step, then dropped', async () => {
  assert.equal(await publishedAfter(['a', 'b'], 999), 2);
  vi.useRealTimers();
  assert.equal(await publishedAfter(['a', 'b'], 1_000), 1);
});
