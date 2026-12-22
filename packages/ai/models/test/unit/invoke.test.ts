// Specification tests of one step (MOD-6, MOD-11 to MOD-32), over the real live transport and AI SDK adapter
// against the synthetic provider. Nothing here reaches a network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { tokensFromUsage } from '../../dist/execution/native-mapping.js';
import {
  answer,
  BOUNDS,
  CAPS,
  call,
  completion,
  exchanges,
  GENERATION_ID,
  KEY,
  MODEL,
  must,
  posts,
  reads,
  record,
  ROUTING,
  sse,
  USAGE,
} from '../fixtures/provider.ts';
import { Output, tool, type ToolSet } from 'ai';
import { z } from 'zod';
import {
  createStepInvoker,
  createTransport,
} from '../../dist/execution/index.js';
import type {
  InvokeContext,
  StepOutcome,
  StepRequest,
} from '../../dist/execution/index.js';

const CLEANUP_MS = 300;
async function invokerWith(caps = CAPS) {
  const transport = await createTransport({
    kind: 'live',
    ...BOUNDS,
    apiKey: KEY,
  });
  return createStepInvoker({
    transport,
    model: MODEL,
    routing: ROUTING,
    caps,
    cleanupMs: CLEANUP_MS,
  });
}
const invoker = await invokerWith();

const tools: ToolSet = {
  read_record: tool({
    description: 'Read one record.',
    inputSchema: z.strictObject({ id: z.string() }),
  }),
  write_note: tool({
    description: 'Write one note.',
    inputSchema: z.strictObject({ text: z.string() }),
  }),
};
type Over = Partial<StepRequest> & { readonly noTools?: true };
/** A step request; `noTools` leaves the tools out and sets the tool choice to none. */
const request = ({ noTools, ...over }: Over = {}): StepRequest => {
  const { tools: offered, ...base } = {
    instructions: 'Be brief.',
    messages: [{ role: 'user', content: 'hello' }],
    toolChoice: noTools ? 'none' : 'auto',
    tools,
    maxOutputTokens: 512,
    abortSignal: new AbortController().signal,
    ...over,
  } as StepRequest;
  return noTools || offered === undefined ? base : { ...base, tools: offered };
};
const noTools = { noTools: true } as const;
const context = (over: Partial<InvokeContext> = {}): InvokeContext => ({
  deadlineAt: Date.now() + 10_000,
  consume: () => true,
  ...over,
});
const invoke = (
  req: Over = {},
  ctx: Partial<InvokeContext> = {},
): Promise<StepOutcome> => invoker.invoke(request(req), context(ctx));
const kind = (outcome: StepOutcome) => outcome.result.kind;
const code = (outcome: StepOutcome) =>
  'code' in outcome.result ? outcome.result.code : undefined;
/** Why the step's evidence did not qualify; undefined when it did or there is none. */
const reasonOf = ({ evidence }: StepOutcome) =>
  evidence !== undefined && !evidence.qualified ? evidence.reason : undefined;
const notAccepted = (outcome: StepOutcome) => {
  assert.ok(
    kind(outcome) !== 'answer' && kind(outcome) !== 'proposals',
    JSON.stringify(outcome.result),
  );
};

/** A body that sends one text frame, then waits; `cancel` resolves unless told otherwise. */
function stalledStream(options: { cancel?: 'never' } = {}): Response {
  const encoder = new TextEncoder();
  const first = `data: ${JSON.stringify({
    id: GENERATION_ID,
    object: 'chat.completion.chunk',
    model: MODEL,
    choices: [
      {
        index: 0,
        delta: { role: 'assistant', content: 'par' },
        finish_reason: null,
      },
    ],
  })}\n\n`;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(first));
    },
    cancel() {
      return options.cancel === 'never'
        ? new Promise<void>(() => undefined)
        : undefined;
    },
  });
  return new Response(body, {
    headers: { 'content-type': 'text/event-stream' },
  });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- transport credential ---------------------------------------------------------------------------------------

test('MOD-6: the live credential is sent in the Authorization header only', async () => {
  answer(() => completion('hello'));
  await invoke();
  assert.equal(exchanges.length, 2);
  for (const exchange of exchanges) {
    assert.equal(exchange.headers.get('authorization'), `Bearer ${KEY}`);
    assert.equal(Buffer.from(exchange.body).toString().includes(KEY), false);
  }
});

// ---- one send, validated result ---------------------------------------------------------------------------------

test('MOD-11: every kind of failure makes exactly one send', async () => {
  const failures: [string, () => Response | Promise<Response>][] = [
    [
      'http 500',
      () => new Response('{"error":{"message":"x"}}', { status: 500 }),
    ],
    [
      'truncated',
      () =>
        sse([
          {
            id: GENERATION_ID,
            choices: [{ index: 0, delta: { content: 'par' } }],
          },
        ])
          .text()
          .then(
            (t) =>
              new Response(t.replace('data: [DONE]\n\n', ''), {
                headers: { 'content-type': 'text/event-stream' },
              }),
          ),
    ],
    ['in-band error', () => sse([{ error: { message: 'boom', code: 500 } }])],
  ];
  for (const [name, respond] of failures) {
    answer(respond);
    const outcome = await invoke();
    notAccepted(outcome);
    assert.equal(posts().length, 1, name);
  }
});

test('MOD-12: stop with text is an answer; with an output specification the parsed object; a bad object fails', async () => {
  answer(() => completion('hello there'));
  const text = await invoke();
  assert.equal(kind(text), 'answer');
  assert.equal('text' in text.result && text.result.text, 'hello there');

  const output = Output.object({
    schema: z.strictObject({ label: z.string() }),
  });
  answer(() => completion('{"label":"ok"}'));
  const object = await invoke({ ...noTools, output });
  assert.equal(kind(object), 'answer');
  assert.deepEqual('object' in object.result && object.result.object, {
    label: 'ok',
  });

  answer(() => completion('{"label":7}'));
  assert.equal(kind(await invoke({ ...noTools, output })), 'failed');
});

test('MOD-13 MOD-15: tool-calls become proposals in native order with the native response messages', async () => {
  answer(() =>
    completion(null, {
      finish: 'tool_calls',
      message: {
        tool_calls: [
          call('c1', 'read_record', '{"id":"a"}'),
          call('c2', 'write_note', '{"text":"b"}'),
        ],
      },
    }),
  );
  const outcome = await invoke();
  assert.equal(kind(outcome), 'proposals');
  assert.ok(outcome.result.kind === 'proposals');
  assert.deepEqual(outcome.result.calls, [
    { toolCallId: 'c1', toolName: 'read_record', input: { id: 'a' } },
    { toolCallId: 'c2', toolName: 'write_note', input: { text: 'b' } },
  ]);
  assert.equal(outcome.result.responseMessages.length, 1);
});

test('MOD-13: a call to a tool not offered is reported as a proposal for the caller to refuse', async () => {
  answer(() =>
    completion(null, {
      finish: 'tool_calls',
      message: { tool_calls: [call('c1', 'nope', '{"id":"a"}')] },
    }),
  );
  const outcome = await invoke();
  assert.equal(kind(outcome), 'proposals');
  assert.ok(outcome.result.kind === 'proposals');
  assert.deepEqual(outcome.result.calls, [
    { toolCallId: 'c1', toolName: 'nope', input: { id: 'a' } },
  ]);
  assert.equal(outcome.result.responseMessages.length, 1);
});

test('MOD-13: a call whose input the schema refuses is reported as a proposal for its tool to refuse', async () => {
  answer(() =>
    completion(null, {
      finish: 'tool_calls',
      message: { tool_calls: [call('c1', 'read_record', '{"id":1}')] },
    }),
  );
  const outcome = await invoke();
  assert.equal(kind(outcome), 'proposals');
  assert.ok(outcome.result.kind === 'proposals');
  assert.deepEqual(outcome.result.calls, [
    { toolCallId: 'c1', toolName: 'read_record', input: { id: 1 } },
  ]);
});

test('MOD-13: a call in a step without tools is never accepted', async () => {
  const cases: [string, string, Over, string?][] = [
    ['read_record', '{"id":"a"}', noTools],
  ];
  for (const [name, args, req, expected] of cases) {
    answer(() =>
      completion(null, {
        finish: 'tool_calls',
        message: { tool_calls: [call('c1', name, args)] },
      }),
    );
    const outcome = await invoke(req);
    notAccepted(outcome);
    if (expected !== undefined) {
      assert.equal(kind(outcome), expected, name);
    }
    assert.equal(posts().length, 1);
  }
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
  const outcome = await invoke();
  assert.equal(kind(outcome), 'failed');
  assert.equal(code(outcome), 'unsupported-continuation-state');
});

// ---- cancellation, deadline, sent ----------------------------------------------------------------------------------

test('MOD-16 MOD-17: an aborted signal cancels and a passed deadline refuses, before the permit is asked', async () => {
  answer(() => completion('hello'));
  let asked = 0;
  const consume = () => ((asked += 1), true);
  const controller = new AbortController();
  controller.abort();
  const cancelled = await invoke(
    { abortSignal: controller.signal },
    { consume },
  );
  assert.equal(kind(cancelled), 'cancelled');
  const late = await invoke({}, { consume, deadlineAt: Date.now() - 1 });
  assert.equal(kind(late), 'refused');
  for (const outcome of [cancelled, late]) {
    assert.equal(outcome.possiblySent, false);
    assert.equal(outcome.evidence, undefined);
  }
  assert.equal(asked, 0);
  assert.equal(exchanges.length, 0);
});

test('MOD-16: an abort or a deadline during the stream is never accepted', async () => {
  answer(() => stalledStream());
  const controller = new AbortController();
  setTimeout(() => {
    controller.abort();
  }, 100);
  const aborted = await invoke({ abortSignal: controller.signal });
  notAccepted(aborted);
  assert.equal(aborted.possiblySent, true);

  answer(async () => (await sleep(400), completion('too late')));
  const expired = await invoke({}, { deadlineAt: Date.now() + 150 });
  notAccepted(expired);
  assert.equal(posts().length, 1);
});

test('MOD-17: a refused permit is proven unsent; a send that failed is possibly sent', async () => {
  answer(() => completion('hello'));
  const refused = await invoke({}, { consume: () => false });
  assert.equal(kind(refused), 'refused');
  assert.equal(refused.possiblySent, false);
  assert.equal(exchanges.length, 0);

  answer(() => new Response('{"error":{"message":"x"}}', { status: 500 }));
  assert.equal((await invoke()).possiblySent, true);
});

// ---- uncertain exposure and metering -------------------------------------------------------------------------------

test('MOD-18 MOD-19: missing usage or a failed send is unknown with absent counts; an explicit zero is known', async () => {
  answer(() => completion('hello', { usage: null }));
  const missing = await invoke();
  assert.equal(kind(missing), 'unknown');
  assert.deepEqual(missing.evidence?.usage, {});

  answer(() => new Response('{"error":{"message":"x"}}', { status: 500 }));
  assert.equal(kind(await invoke()), 'unknown');

  answer(
    () =>
      completion('hello', {
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      }),
    () => record({ native_tokens_prompt: 0, native_tokens_completion: 0 }, '0'),
  );
  const zero = await invoke();
  assert.equal(kind(zero), 'answer');
  assert.deepEqual(zero.evidence?.usage, { input: 0, output: 0 });
});

test('MOD-19: token counts are the provider-reported ones', async () => {
  answer(() => completion('hello'));
  assert.deepEqual((await invoke()).evidence?.usage, { input: 4, output: 3 });
});

test('MOD-37: an answer observation carries the provider-reported input and output counts', async () => {
  answer(() => completion('hello'));
  const { result } = await invoke();
  assert.equal(result.kind, 'answer');
  assert.deepEqual(result.usage, { inputTokens: 4, outputTokens: 3 });
});

// ---- effect id and supplier evidence ------------------------------------------------------------------------------

test('MOD-20: the header effect id reaches the port once, before any text, and is the outcome id', async () => {
  const events: string[] = [];
  answer(() =>
    completion('hello', { headers: { 'x-generation-id': GENERATION_ID } }),
  );
  const outcome = await invoke(
    {},
    {
      onEffectId: (id) => void events.push(`id:${id}`),
      preview: (text) => Promise.resolve(events.push(`text:${text}`)),
    },
  );
  await sleep(10);
  assert.deepEqual(events, [`id:${GENERATION_ID}`, 'text:hello']);
  assert.deepEqual(outcome.evidence?.effectIds, [GENERATION_ID]);
});

test('MOD-20: a port that never settles or throws does not change the step', async () => {
  answer(() => completion('hello'));
  const plain = await invoke();
  for (const onEffectId of [
    () => new Promise<void>(() => undefined),
    () => {
      throw new Error('x');
    },
  ]) {
    answer(() => completion('hello'));
    assert.deepEqual(await invoke({}, { onEffectId }), plain);
  }
});

test('MOD-21 MOD-26: a known charge is the exact supplier text and counts, read once with GET', async () => {
  answer(
    () => completion('hello'),
    () => record({}, '0.000123000'),
  );
  const outcome = await invoke();
  assert.deepEqual(outcome.evidence, {
    qualified: true,
    amount: '0.000123000',
    tokens: { input: 4, output: 3 },
    effectIds: [GENERATION_ID],
    usage: { input: 4, output: 3 },
    finishReason: 'stop',
  });
  assert.equal(posts().length, 1);
  assert.equal(reads().length, 1);
  assert.equal(
    new URL(must(reads()[0], 'the generation read').url).searchParams.get('id'),
    GENERATION_ID,
  );
});

test('MOD-22 MOD-24: a record that does not qualify is unresolved and read once', async () => {
  const records: [string, Response][] = [
    ['identity', record({ id: 'gen-other' })],
    ['model', record({ model: 'other/model' })],
    ['provider', record({ provider_name: 'Other' })],
    ['byok', record({ is_byok: true })],
    ['cancelled', record({ cancelled: true })],
    ['negative cost', record({}, '-0.1')],
    ['string cost', record({}, '"0.1"')],
    ['malformed', new Response('{not json')],
  ];
  for (const [name, response] of records) {
    answer(
      () => completion('hello'),
      () => response.clone(),
    );
    const outcome = await invoke();
    assert.equal(outcome.evidence?.qualified, false, name);
    assert.equal(reads().length, 1, name);
  }
});

test('MOD-22: a second, different effect id leaves the charge unresolved as an identity conflict', async () => {
  answer(() =>
    completion('hello', { headers: { 'x-generation-id': 'gen-header' } }),
  );
  const ids: string[] = [];
  const outcome = await invoke({}, { onEffectId: (id) => void ids.push(id) });
  assert.equal(reasonOf(outcome), 'identity-conflict');
  assert.deepEqual(ids, ['gen-header']);
});

test('MOD-23: a record that contradicts the stream is unresolved', async () => {
  for (const response of [
    record({ native_tokens_prompt: 5 }),
    record({}, '0.000124'),
  ]) {
    answer(
      () => completion('hello'),
      () => response.clone(),
    );
    assert.equal(reasonOf(await invoke()), 'contradictory');
  }
});

test('MOD-24: a transient miss is read again; a refused credential is not', async () => {
  let n = 0;
  answer(
    () => completion('hello'),
    () => ((n += 1), n === 1 ? new Response('', { status: 404 }) : record()),
  );
  assert.equal((await invoke()).evidence?.qualified, true);
  assert.equal(reads().length, 2);

  answer(
    () => completion('hello'),
    () => new Response('', { status: 401 }),
  );
  assert.equal((await invoke()).evidence?.qualified, false);
  assert.equal(reads().length, 1);
});

test('MOD-26 MOD-31: without a supplier cost the charge stays unresolved, by the deadline, never the stream cost', async () => {
  answer(
    () => completion('hello'),
    () => record({}, null),
  );
  const started = Date.now();
  const outcome = await invoke({}, { deadlineAt: Date.now() + 1_000 });
  assert.equal(outcome.evidence?.qualified, false);
  assert.ok(Date.now() - started < 2_000);
  assert.ok(reads().length >= 2);
});

test('MOD-31: a record larger than the record bound is not read', async () => {
  answer(
    () => completion('hello'),
    () => record({ padding: 'x'.repeat(70 * 1024) }),
  );
  assert.equal((await invoke()).evidence?.qualified, false);
  assert.equal(reads().length, 1);
});

test('MOD-27: an outcome is plain data without the credential', async () => {
  answer(() =>
    completion(null, {
      finish: 'tool_calls',
      message: { tool_calls: [call('c1', 'read_record', '{"id":"a"}')] },
    }),
  );
  const outcome = await invoke();
  assert.deepEqual(structuredClone(outcome), outcome);
  assert.equal(JSON.stringify(outcome).includes(KEY), false);
});

// ---- bounds -------------------------------------------------------------------------------------------------------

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
    kind(await (await invokerWith(fits)).invoke(request(), context())),
    'answer',
  );
  const over = [
    { ...fits, events: 3 },
    { ...fits, textUnits: 4 },
    { ...fits, metadataBytes: 64 },
    { ...fits, rawBytes: 4_096 },
  ];
  for (const caps of over) {
    answer(padded);
    notAccepted(await (await invokerWith(caps)).invoke(request(), context()));
    assert.equal(posts().length, 1, JSON.stringify(caps));
  }
});

test('MOD-30: a stopped step returns within the cleanup bound though its body never acknowledges cancellation', async () => {
  answer(() => stalledStream({ cancel: 'never' }));
  const controller = new AbortController();
  setTimeout(() => {
    controller.abort();
  }, 50);
  const started = Date.now();
  notAccepted(await invoke({ abortSignal: controller.signal }));
  assert.ok(Date.now() - started < 50 + CLEANUP_MS + 200);
});

// ---- preview ------------------------------------------------------------------------------------------------------

test('MOD-32: preview gets the text, never reasoning, and a stalled or failing publisher changes nothing', async () => {
  const reasoningThenText = () =>
    sse([
      {
        id: GENERATION_ID,
        model: MODEL,
        choices: [
          {
            index: 0,
            delta: {
              role: 'assistant',
              reasoning: 'secret',
              reasoning_details: [{ type: 'reasoning.text', text: 'secret' }],
            },
            finish_reason: null,
          },
        ],
      },
      {
        id: GENERATION_ID,
        model: MODEL,
        choices: [{ index: 0, delta: { content: 'hel' }, finish_reason: null }],
      },
      {
        id: GENERATION_ID,
        model: MODEL,
        choices: [
          { index: 0, delta: { content: 'lo' }, finish_reason: 'stop' },
        ],
        usage: USAGE,
      },
    ]);
  answer(reasoningThenText);
  const seen: string[] = [];
  const reference = await invoke(
    {},
    { preview: (t) => Promise.resolve(seen.push(t)) },
  );
  await sleep(10);
  assert.deepEqual(seen, ['hel', 'lo']);

  for (const preview of [
    () => new Promise<void>(() => undefined),
    () => Promise.reject(new Error('broker down')),
    () => Promise.resolve(false),
  ]) {
    answer(reasoningThenText);
    assert.deepEqual(await invoke({}, { preview }), reference);
  }
});

test('MOD-41: cached input and reasoning output are counted only where the provider reported them', () => {
  assert.deepEqual(
    tokensFromUsage({
      raw: {
        prompt_tokens: 10,
        completion_tokens: 5,
        prompt_tokens_details: { cached_tokens: 8 },
        completion_tokens_details: { reasoning_tokens: 2 },
      },
    }),
    { input: 10, output: 5, cachedInput: 8, reasoning: 2 },
  );
  assert.deepEqual(
    tokensFromUsage({ raw: { prompt_tokens: 10, completion_tokens: 5 } }),
    { input: 10, output: 5 },
  );
});
