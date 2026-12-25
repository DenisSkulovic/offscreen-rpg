import { setImmediate } from 'node:timers/promises';
import { createModelServices } from '@offscreen/models/execution';
import type {
  InvokeContext,
  LiveTransportConfig,
  ModelServices,
  ModelServicesConfig,
  ScriptedTransportConfig,
  StepRequest,
  TransportBounds,
} from '@offscreen/models/execution';
import { expect, test, vi } from 'vitest';

const NOW = 1_000_000;
const BOUNDS: TransportBounds = {
  baseURL: 'https://provider.invalid/api/v1',
  endpointPath: '/chat/completions',
  maxRequestBytes: 64 * 1024,
  maxResponseBytes: 1024 * 1024,
  effectIdHeaders: ['x-generation-id'],
};
const LIVE: LiveTransportConfig = {
  kind: 'live',
  apiKey: 'dummy-key',
  ...BOUNDS,
};
const ROUTING = {
  only: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
};
const CAPS = {
  events: 64,
  textUnits: 64,
  metadataBytes: 4096,
  rawBytes: 8192,
};
/** Every method an application may call: the compiler refuses one too many and one too few. */
const METHODS: {
  readonly [S in keyof ModelServices]: Readonly<
    Record<Exclude<keyof ModelServices[S], 'supplier'>, 'function'>
  >;
} = {
  steps: { prepareWire: 'function', invoke: 'function' },
  charges: { resolveCharge: 'function' },
};

function makeFrame(content: string, finish: 'stop' | null): string {
  const choice = { index: 0, delta: { content }, finish_reason: finish };
  return `data: ${JSON.stringify({ id: 'gen-1', model: 'm', choices: [choice] })}\n\n`;
}

function makeStream(body: string | ReadableStream): Response {
  return new Response(body, {
    headers: { 'content-type': 'text/event-stream' },
  });
}

function makeHello(): Response {
  return makeStream(`${makeFrame('hello', 'stop')}data: [DONE]\n\n`);
}

/** One frame, then silence. */
function makeStalled(): Response {
  const first = new TextEncoder().encode(makeFrame('par', null));
  return makeStream(
    new ReadableStream({
      start(controller) {
        controller.enqueue(first);
      },
      pull: () => new Promise(() => undefined),
    }),
  );
}

function makeScripted(
  changes: Partial<ScriptedTransportConfig> = {},
): ScriptedTransportConfig {
  return { kind: 'scripted', script: makeHello, ...BOUNDS, ...changes };
}

function create(changes: Partial<ModelServicesConfig> = {}): ModelServices {
  return createModelServices({
    transport: makeScripted(),
    model: 'openai/gpt-4o-mini',
    routing: ROUTING,
    caps: CAPS,
    ...changes,
  });
}

function makeRequest(): StepRequest {
  return {
    instructions: 'Be brief.',
    messages: [{ role: 'user', content: 'hello' }],
    maxOutputTokens: 5,
    abortSignal: new AbortController().signal,
  };
}

/** The ports of one step on virtual time, well before its deadline. */
function makeContext(): InvokeContext {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'Date'],
    now: NOW,
  });
  return { deadlineAt: NOW + 100_000, consume: () => true };
}

/** Lets a stream that waits for nothing but its own turns go as far as it can. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) {
    await setImmediate();
  }
}

test.each([
  {
    id: 'transport kind',
    message: 'unknown transport kind',
    changes: { transport: Object.assign({ ...LIVE }, { kind: 'mock' }) },
  },
  {
    id: 'base URL',
    message: 'invalid transport baseURL',
    changes: { transport: { ...LIVE, baseURL: 'file:///x' } },
  },
  {
    id: 'endpoint path',
    message: 'invalid transport config',
    changes: {
      transport: Object.assign({ ...LIVE }, { endpointPath: '/other' }),
    },
  },
  {
    id: 'request bound',
    message: 'invalid transport config',
    changes: { transport: { ...LIVE, maxRequestBytes: 0 } },
  },
  {
    id: 'routing',
    message:
      'step invoker routing must set allow_fallbacks: false, require_parameters: true, data_collection: deny, zdr: true and a non-empty only list',
    changes: {
      transport: LIVE,
      routing: { ...ROUTING, allow_fallbacks: true },
    },
  },
  {
    id: 'event cap',
    message: 'events must be a positive safe integer',
    changes: { transport: LIVE, caps: { ...CAPS, events: 0 } },
  },
  {
    id: 'text cap',
    message: 'textUnits must be a positive safe integer',
    changes: { transport: LIVE, caps: { ...CAPS, textUnits: 1.5 } },
  },
  {
    id: 'raw body cap',
    message: 'rawBytes must be a positive safe integer',
    changes: { transport: LIVE, caps: { ...CAPS, rawBytes: Number.NaN } },
  },
  {
    id: 'raw body cap below another',
    message: 'rawBytes must cover events, textUnits and metadataBytes',
    changes: { transport: LIVE, caps: { ...CAPS, rawBytes: 4095 } },
  },
])(
  'MOD-1 MOD-9 MOD-93 MOD-147 an invalid $id throws when the services are made, before any request',
  ({ message, changes }) => {
    const fetch = vi.spyOn(globalThis, 'fetch');

    expect(() => create(changes)).toThrow(new TypeError(message));

    expect(fetch).not.toHaveBeenCalled();
  },
);

test('MOD-146 a scripted transport without a script function throws when the services are made', () => {
  const transport = Object.assign(makeScripted(), { script: undefined });

  expect(() => create({ transport })).toThrow(
    new TypeError('scripted transport needs a script function'),
  );
});

test('MOD-78 MOD-79 a route is its steps, only prepared or invoked, and its charges', () => {
  const { steps, charges, ...others } = create({ transport: LIVE });

  expect(others).toStrictEqual({});
  expect({
    steps: {
      prepareWire: typeof steps.prepareWire,
      invoke: typeof steps.invoke,
    },
    charges: { resolveCharge: typeof charges.resolveCharge },
  }).toStrictEqual(METHODS);
});

test.each([
  {
    supplier: 'openrouter',
    transport: { ...LIVE, baseURL: 'https://other.invalid/api/v1' },
  },
  {
    supplier: 'scripted',
    transport: makeScripted({ baseURL: 'https://openrouter.ai/api/v1' }),
  },
])(
  'MOD-38 a $transport.kind transport to $transport.baseURL bills as $supplier',
  ({ supplier, transport }) => {
    const { charges } = create({ transport });

    expect(charges.supplier).toBe(supplier);
  },
);

test('MOD-8 MOD-45 MOD-95 MOD-152 a step is answered by the script, given the configured model and routing, with no network', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  const script = vi.fn((_wire: Uint8Array) => makeHello());
  const { steps } = create({
    model: 'some/model',
    transport: makeScripted({ script }),
  });

  const outcome = await steps.invoke(makeRequest(), makeContext());

  expect(outcome.result).toMatchObject({ kind: 'answer', text: 'hello' });
  expect(
    script.mock.calls.map(([wire]): unknown =>
      JSON.parse(Buffer.from(wire).toString()),
    ),
  ).toStrictEqual([
    expect.objectContaining({ model: 'some/model', provider: ROUTING }),
  ]);
  expect(fetch).not.toHaveBeenCalled();
});

test('MOD-6 a live step carries the credential in its Authorization header and nowhere else', async () => {
  const sent: { url: string; headers: [string, string][]; body: string }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    sent.push({
      url: request.url,
      headers: [...request.headers],
      body: await request.text(),
    });
    return makeHello();
  });
  const { steps } = create({ transport: LIVE });

  await steps.invoke(makeRequest(), makeContext());

  expect(sent).toHaveLength(1);
  expect(
    sent[0]?.headers.filter(([, value]) => value.includes('dummy-key')),
  ).toStrictEqual([['authorization', 'Bearer dummy-key']]);
  expect(sent[0]?.url).toBe('https://provider.invalid/api/v1/chat/completions');
  expect(sent[0]?.body).not.toContain('dummy-key');
});

test('MOD-22 MOD-78 the records are read over the same transport', async () => {
  const generation = vi.fn(() => new Response('{}', { status: 418 }));
  const { charges } = create({ transport: makeScripted({ generation }) });

  const answer = await charges.resolveCharge(
    { effectId: 'gen-1', model: 'm', host: null },
    new AbortController().signal,
  );

  expect(answer).toStrictEqual({
    kind: 'unavailable',
    code: 'http_error',
    status: 418,
  });
  expect(generation).toHaveBeenCalledTimes(1);
});

test.each([
  { textUnits: 5, kind: 'answer' },
  { textUnits: 4, kind: 'unknown' },
])(
  'MOD-29 MOD-125 a reply of 5 text units under a cap of $textUnits ends as $kind',
  async ({ textUnits, kind }) => {
    const { steps } = create({ caps: { ...CAPS, textUnits } });

    const outcome = await steps.invoke(makeRequest(), makeContext());

    expect(outcome.result.kind).toBe(kind);
  },
);

test.each([
  { waitedMs: 499, ends: [] },
  { waitedMs: 500, ends: ['unknown'] },
])(
  'MOD-126 a stream silent for $waitedMs ms under a stall bound of 500 has ended as $ends',
  async ({ waitedMs, ends }) => {
    const { steps } = create({
      timeout: { chunkMs: 500 },
      transport: makeScripted({ script: makeStalled }),
    });
    const kinds: string[] = [];
    steps.invoke(makeRequest(), makeContext()).then(
      ({ result }) => kinds.push(result.kind),
      () => kinds.push('threw'),
    );
    await settle();

    vi.advanceTimersByTime(waitedMs);
    await settle();

    expect(kinds).toStrictEqual(ends);
  },
);
