import { setImmediate } from 'node:timers/promises';
import {
  createModelServices,
  TransportRefusedError,
} from '@offscreen/models/execution';
import type {
  InvokeContext,
  ModelServices,
  ModelServicesConfig,
  StepRequest,
} from '@offscreen/models/execution';
import type { ModelSettings } from '@offscreen/models/schemas';
import { expect, test, vi } from 'vitest';

const NOW = 1_000_000;
type Transport = ModelServicesConfig['transport'];
type Scripted = Extract<Transport, { kind: 'scripted' }>;

const LIVE: Transport = { kind: 'live', apiKey: 'dummy-key' };
const SETTINGS: ModelSettings = {
  supplier: 'scripted',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  endpoint: 'https://provider.invalid/api/v1/chat/completions',
  unitPrices: {
    inputMicrousdPerMillionTokens: '3000000',
    outputMicrousdPerMillionTokens: '15000000',
  },
  maxOutputTokensPerStep: 333,
  maxInputTokensPerStep: 1000,
};
const LIVE_SETTINGS: ModelSettings = { ...SETTINGS, supplier: 'openrouter' };
const ROUTING = {
  only: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
  max_price: { prompt: 3, completion: 15, request: 0 },
};
/** Every method an application may call: the compiler refuses one too many and one too few. */
const METHODS: {
  readonly [S in 'steps' | 'charges']: Readonly<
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

function makeScripted(changes: Partial<Scripted> = {}): Scripted {
  return { kind: 'scripted', script: makeHello, ...changes };
}

function create(changes: Partial<ModelServicesConfig> = {}): ModelServices {
  return createModelServices({
    settings: SETTINGS,
    transport: makeScripted(),
    ...changes,
  });
}

/** Services over the live transport, with the settings of a live model. */
function createLive(): ModelServices {
  return create({ settings: LIVE_SETTINGS, transport: LIVE });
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

/** A whole reply of one text of the given length. */
function makeText(units: number): Response {
  return makeStream(`${makeFrame('a'.repeat(units), 'stop')}data: [DONE]\n\n`);
}

const RESPONSE_BOUND = 8_388_608;

/** A whole reply of exactly `bytes` bytes of body, filled with comment lines, which carry nothing. */
function makeBody(bytes: number): Response {
  const reply = `${makeFrame('hello', 'stop')}data: [DONE]\n\n`;
  const rest = bytes - reply.length;
  const line = `:${'a'.repeat(1022)}\n`;
  const lines = line.repeat(Math.floor(rest / line.length) - 1);
  const last = `:${'a'.repeat(rest - lines.length - 2)}\n`;
  return makeStream(`${lines}${last}${reply}`);
}

/** A whole reply under a response header of the given length, which counts as metadata. */
function makeHeader(length: number): Response {
  const response = makeHello();
  response.headers.set('x-filler', 'a'.repeat(length));
  return response;
}

test.each([
  {
    id: 'an unknown transport kind',
    message: 'unknown transport kind',
    changes: { transport: Object.assign({ ...LIVE }, { kind: 'mock' }) },
  },
  {
    id: 'scripted settings over the live transport',
    message:
      'the model names supplier scripted, which its transport does not bill through',
    changes: { transport: LIVE },
  },
  {
    id: 'live settings over a scripted transport',
    message:
      'the model names supplier openrouter, which its transport does not bill through',
    changes: { settings: LIVE_SETTINGS },
  },
])(
  'MOD-1 MOD-181 $id throws when the services are made, before any request',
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

test('MOD-78 MOD-79 MOD-182 the services of a model are its steps, only prepared or invoked, its charges, its quote and what its settings say', () => {
  const { steps, charges, quote, route, prices, maxOutputTokens, ...others } =
    createLive();

  expect(others).toStrictEqual({});
  expect({
    steps: {
      prepareWire: typeof steps.prepareWire,
      invoke: typeof steps.invoke,
    },
    charges: { resolveCharge: typeof charges.resolveCharge },
  }).toStrictEqual(METHODS);
  expect({ route, prices, maxOutputTokens }).toStrictEqual({
    route: {
      source: 'llm',
      provider: 'openrouter',
      item: 'openai/gpt-4o-mini',
      host: 'openai',
    },
    prices: LIVE_SETTINGS.unitPrices,
    maxOutputTokens: 333,
  });
  // 1000 input tokens at 3 micro-USD and 333 output tokens at 15.
  expect(quote({ bytes: new Uint8Array(5000) })).toBe(7995n);
});

test.each([
  { supplier: 'openrouter', settings: LIVE_SETTINGS, transport: LIVE },
  { supplier: 'scripted', settings: SETTINGS, transport: makeScripted() },
])(
  'MOD-38 a $transport.kind transport bills as $supplier',
  ({ supplier, settings, transport }) => {
    const { charges } = create({ settings, transport });

    expect(charges.supplier).toBe(supplier);
  },
);

test('MOD-8 MOD-40 MOD-45 MOD-152 a step is answered by the script, given the model and host of the settings, with no network', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  const script = vi.fn((_wire: Uint8Array) => makeHello());
  const { steps } = create({
    settings: { ...SETTINGS, modelId: 'some/model' },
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

test('MOD-65 MOD-160 MOD-210 a live and a scripted model with the same settings get the same bytes, with the prices of the settings as the highest', async () => {
  const live = createLive();
  const scripted = create({
    settings: { ...LIVE_SETTINGS, supplier: 'scripted' },
    transport: makeScripted(),
  });

  const [sent, rehearsed] = await Promise.all([
    live.steps.prepareWire(makeRequest()),
    scripted.steps.prepareWire(makeRequest()),
  ]);

  expect(JSON.parse(Buffer.from(sent.bytes).toString())).toMatchObject({
    provider: ROUTING,
  });
  expect(rehearsed.sha256).toBe(sent.sha256);
});

test('MOD-2 MOD-6 a live step goes to the endpoint of the settings, with the credential in its Authorization header and nowhere else', async () => {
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
  const { steps } = createLive();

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
  { units: 1_048_576, kind: 'answer' },
  { units: 1_048_577, kind: 'unknown' },
])(
  'MOD-29 MOD-125 a reply of $units text units, against a cap of 1048576, ends as $kind',
  async ({ units, kind }) => {
    const transport = makeScripted({ script: () => makeText(units) });
    const { steps } = create({ transport });

    const outcome = await steps.invoke(makeRequest(), makeContext());

    expect(outcome.result.kind).toBe(kind);
  },
);

test('MOD-149 a request of more than 2 MiB is not prepared', async () => {
  const { steps } = create();
  const request = { ...makeRequest(), instructions: 'a'.repeat(2_097_152) };

  await expect(steps.prepareWire(request)).rejects.toThrow(
    TransportRefusedError,
  );
});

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

test.each([
  { bytes: RESPONSE_BOUND, kind: 'answer' },
  { bytes: RESPONSE_BOUND + 1, kind: 'unknown' },
])(
  'MOD-5 MOD-29 a response body of $bytes bytes, against a bound of 8388608, ends as $kind',
  async ({ bytes, kind }) => {
    const transport = makeScripted({ script: () => makeBody(bytes) });
    const { steps } = create({ transport });

    const outcome = await steps.invoke(makeRequest(), makeContext());

    expect(outcome.result.kind).toBe(kind);
  },
);

test.each([
  { length: 2_097_152 - 4096, kind: 'answer' },
  { length: 2_097_152, kind: 'unknown' },
])(
  'MOD-29 a reply under a header of $length characters, against a metadata cap of 2097152 bytes, ends as $kind',
  async ({ length, kind }) => {
    const transport = makeScripted({ script: () => makeHeader(length) });
    const { steps } = create({ transport });

    const outcome = await steps.invoke(makeRequest(), makeContext());

    expect(outcome.result.kind).toBe(kind);
  },
);
