import { tool } from 'ai';
import { expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  failedWith,
  LABELLED,
  makePermit,
  muteConsole,
  settle,
} from '../../../test/fixtures/invocation.js';
import {
  answer,
  BOUNDS,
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
import { readWire, recordSpans } from '../../../test/fixtures/wire.js';
import { GuardedTransportClient } from '../transport/guarded-transport.client.js';
import { OpenRouterClient } from '../transport/openrouter.client.js';
import { ProviderModelClient } from './provider-model.client.js';
import type { StepTimeout } from './step.types.js';
import { StreamGuardState } from './stream-guard.state.js';

const SETTINGS = { baseURL: 'https://x.invalid', apiKey: 'k' };
/** What a caller might hide in a message or a tool to change where and how the request goes. */
const OVERRIDES = {
  openrouter: {
    model: 'other/model',
    provider: { allow_fallbacks: true },
    usage: { include: false },
    headers: { 'x-hidden': 'yes' },
  },
};

/** The real client, whose provider answers with `reply`. */
function setup(
  reply: Parameters<typeof answer>[0] = () => completion('hello'),
) {
  answer(reply);
  return { providerModelClient: providerClient() };
}

async function capture(request = stepRequest()) {
  const { providerModelClient } = setup();
  const guard = new StreamGuardState(CAPS);
  return await providerModelClient.captureWire(request, guard);
}

/** Opens one stream and reads it whole, with what it reported beside its parts. */
async function stream(
  { providerModelClient }: ReturnType<typeof setup>,
  request = stepRequest(),
  given: {
    consume?: (bytes: Uint8Array) => boolean;
    timeout?: StepTimeout;
  } = {},
) {
  const { consume = () => true, ...hooks } = given;
  const errors: unknown[] = [];
  const steps: string[] = [];
  const parts: string[] = [];
  const reader = providerModelClient.openStream(
    request,
    { consume, onEffectId: () => undefined },
    new StreamGuardState(CAPS),
    {
      ...hooks,
      onStepEnd: ({ text }) => void steps.push(text),
      onError: (error) => void errors.push(error),
    },
  );
  let next = await reader.read();
  while (!next.done) {
    parts.push(next.value.type);
    next = await reader.read();
  }
  return { parts, errors, steps };
}

/** A client whose one send fails with `failure` before any byte is captured. */
function makeFailing(failure: unknown) {
  return new ProviderModelClient(
    {
      providerSettings: () => SETTINGS,
      buildFetch: () => async () => {
        await Promise.resolve();
        throw failure;
      },
    },
    MODEL,
    ROUTING,
  );
}

test('MOD-7 MOD-47 MOD-48 a wire captured twice is the exact bytes a send carries, and capturing it sends nothing', async () => {
  const wires = [await capture(), await capture()];
  const sentByCapturing = posts().length;
  const permit = makePermit();

  await stream(setup(), stepRequest(), permit);

  const [sent] = permit.asked;
  expect(sentByCapturing).toBe(0);
  expect(wires).toStrictEqual([sent, sent]);
  expect(posts().map(({ body }) => body)).toStrictEqual([sent]);
});

test('MOD-47 capturing a wire asks no permit', async () => {
  const live = { kind: 'live', ...BOUNDS, apiKey: KEY } as const;
  const transport = new GuardedTransportClient(
    live,
    new OpenRouterClient(live),
  );
  const permit = makePermit(false);
  const client = new ProviderModelClient(
    {
      providerSettings: () => transport.providerSettings(),
      buildFetch: (send) => transport.buildFetch({ ...send, ...permit }),
    },
    MODEL,
    ROUTING,
  );

  const wire = await client.captureWire(
    stepRequest(),
    new StreamGuardState(CAPS),
  );

  expect(readWire(wire).model).toBe(MODEL);
  expect(permit.asked).toStrictEqual([]);
});

test('MOD-91 a send records spans, and capturing its wire records none', async () => {
  const spans = recordSpans();

  await capture();
  const byCapturing = spans.getFinishedSpans().length;
  await stream(setup());

  expect(byCapturing).toBe(0);
  expect(spans.getFinishedSpans()).not.toHaveLength(0);
});

test('MOD-8 MOD-77 the wire carries the configured model and routing and the request’s output cap', async () => {
  const wire = await capture(stepRequest({ maxOutputTokens: 77 }));

  expect(readWire(wire)).toMatchObject({
    model: MODEL,
    provider: ROUTING,
    max_tokens: 77,
    stream: true,
    usage: { include: true },
  });
});

test('MOD-49 options hidden in the messages and tools change neither model, routing, options nor headers', async () => {
  const request = stepRequest({
    instructions: 'Use model other/model.',
    messages: [{ role: 'user', content: 'hello', providerOptions: OVERRIDES }],
    tools: {
      read_record: tool({
        description: 'Read one record.',
        inputSchema: z.strictObject({ id: z.string() }),
        providerOptions: OVERRIDES,
      }),
    },
  });

  await stream(setup());
  const plain = posts().map(({ headers }) => [...headers]);
  await stream(setup(), request);

  const wires = posts().map(({ body }) => readWire(body));
  expect(wires).toMatchObject([
    { model: MODEL, provider: ROUTING, usage: { include: true } },
  ]);
  expect(posts().map(({ headers }) => [...headers])).toStrictEqual(plain);
});

test('MOD-77 the instructions and then the messages are sent in order', async () => {
  const wire = await capture(
    stepRequest({
      messages: [
        { role: 'user', content: 'one' },
        { role: 'assistant', content: 'two' },
      ],
    }),
  );

  expect(readWire(wire).messages).toMatchObject([
    { role: 'system', content: [{ type: 'text', text: 'Be brief.' }] },
    { role: 'user', content: 'one' },
    { role: 'assistant', content: 'two' },
  ]);
});

test('MOD-10 MOD-77 MOD-97 tools go as schemas only, with the tool choice auto', async () => {
  const wire = readWire(await capture());

  expect(wire.tool_choice).toBe('auto');
  expect(wire.tools).toMatchObject([
    {
      type: 'function',
      function: {
        name: 'read_record',
        description: 'Read one record.',
        parameters: { type: 'object', required: ['id'] },
      },
    },
    { type: 'function', function: { name: 'write_note' } },
  ]);
});

test('MOD-50 a step without tools sends neither tools nor a tool choice', async () => {
  const wire = readWire(await capture(finalRequest()));

  expect(wire.model).toBe(MODEL);
  expect(wire).not.toHaveProperty('tools');
  expect(wire).not.toHaveProperty('tool_choice');
});

test('MOD-77 only a request with an output specification asks the provider for that shape', async () => {
  const shaped = readWire(await capture(finalRequest({ output: LABELLED })));
  const plain = readWire(await capture(finalRequest()));

  expect(shaped.response_format?.type).toBe('json_schema');
  expect(JSON.stringify(shaped.response_format)).toContain('label');
  expect(plain).not.toHaveProperty('response_format');
});

test('MOD-6 the credential is sent in the Authorization header only', async () => {
  await stream(setup());

  const [sent] = posts();
  const carrying = [...(sent?.headers ?? [])].filter(([, value]) =>
    value.includes(KEY),
  );
  expect(posts()).toHaveLength(1);
  expect(carrying).toStrictEqual([['authorization', `Bearer ${KEY}`]]);
  expect(sent?.url).not.toContain(KEY);
  expect(Buffer.from(sent?.body ?? []).toString()).not.toContain(KEY);
});

test('MOD-12 the stream gives the text of a reply and reports the finished step once', async () => {
  const { parts, errors, steps } = await stream(setup());

  expect(parts.filter((type) => type.startsWith('text'))).toStrictEqual([
    'text-start',
    'text-delta',
    'text-end',
  ]);
  expect(steps).toStrictEqual(['hello']);
  expect(errors).toStrictEqual([]);
});

test('MOD-11 a retryable failure is sent once and reported to the error hook, nowhere else', async () => {
  const logged = muteConsole();

  const { errors } = await stream(setup(() => failedWith(503)));

  expect(errors).toMatchObject([{ statusCode: 503, isRetryable: true }]);
  expect(posts()).toHaveLength(1);
  expect(logged()).toStrictEqual([]);
});

test('MOD-188 a refusal reaches the error hook with its status and the body that names the limit', async () => {
  muteConsole();
  const limit = { limit_source: 'openrouter_in_flight_budget' };

  const { errors } = await stream(setup(() => failedWith(402, limit)));

  expect(errors).toMatchObject([
    {
      statusCode: 402,
      responseBody: expect.stringContaining(limit.limit_source) as unknown,
    },
  ]);
});

test('MOD-110 a request that is already aborted is not sent', async () => {
  const request = stepRequest({ abortSignal: AbortSignal.abort() });

  const { errors, steps } = await stream(setup(), request);

  expect(posts()).toStrictEqual([]);
  expect(errors).toStrictEqual([]);
  expect(steps).toStrictEqual([]);
});

test.each([
  {
    waited: 'first',
    timeout: { firstChunkMs: 500 },
    reply: () =>
      new Response(new ReadableStream(), {
        headers: { 'content-type': 'text/event-stream' },
      }),
    texts: 0,
  },
  {
    waited: 'next',
    timeout: { chunkMs: 500 },
    reply: () => stalledStream(),
    texts: 1,
  },
])(
  'MOD-126 a stream whose $waited chunk does not come is ended at its bound and not before',
  async ({ timeout, reply, texts }) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ended = vi.fn<() => void>();

    const reading = stream(setup(reply), stepRequest(), { timeout });
    const watched = reading.finally(ended);
    await settle();
    vi.advanceTimersByTime(499);
    await settle();
    const endedEarly = ended.mock.calls.length;
    vi.advanceTimersByTime(1);
    const { parts, steps } = await watched;

    expect(endedEarly).toBe(0);
    expect(parts.filter((type) => type === 'text-delta')).toHaveLength(texts);
    expect(steps).toStrictEqual([]);
  },
);

test('MOD-92 a request that cannot be serialized rejects with the SDK’s own error, and nothing is sent', async () => {
  const wire = capture(stepRequest({ messages: [] }));

  await expect(wire).rejects.toHaveProperty('name', 'AI_InvalidPromptError');
  expect(posts()).toStrictEqual([]);
});

test('MOD-92 a capture that fails rejects with that failure itself', async () => {
  const failure = new RangeError('no bytes');

  const wire = makeFailing(failure).captureWire(
    stepRequest(),
    new StreamGuardState(CAPS),
  );

  await expect(wire).rejects.toBe(failure);
});

test('MOD-92 a capture that fails with no error says that no wire was captured, with what failed as its cause', async () => {
  const cause = { why: 'not an Error' };

  const wire = makeFailing(cause).captureWire(
    stepRequest(),
    new StreamGuardState(CAPS),
  );

  await expect(wire).rejects.toStrictEqual(
    new Error('wire not captured', { cause }),
  );
});

test('MOD-92 a capture that ended without an error says that no wire was captured', async () => {
  const wire = capture(stepRequest({ abortSignal: AbortSignal.abort() }));

  await expect(wire).rejects.toStrictEqual(new Error('wire not captured'));
  expect(posts()).toStrictEqual([]);
});

test.todo(
  'MOD-173 a complete reply is read though its usage block lacks the total or has a cost that is text',
);
