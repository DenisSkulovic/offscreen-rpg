import { APICallError } from 'ai';
import type { LanguageModelUsage } from 'ai';
import { expect, test } from 'vitest';
import { stepRequest } from '../../../test/fixtures/step.js';
import {
  costFromMetadata,
  quantityFromUsage,
  tokensFromUsage,
  toNativeContent,
  toNativeResult,
  toNativeToolCalls,
} from './native-result.mapper.js';

const USAGE: LanguageModelUsage = {
  inputTokens: 4,
  inputTokenDetails: {
    noCacheTokens: 4,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  },
  outputTokens: 3,
  outputTokenDetails: { textTokens: 3, reasoningTokens: 0 },
  totalTokens: 7,
  raw: { prompt_tokens: 4, completion_tokens: 3 },
};
const MESSAGES = [{ role: 'assistant', content: 't' }];
const ABSENT = { state: 'absent' };
const COUNTED = {
  quantity: { state: 'known', value: 7 },
  tokens: { input: 4, output: 3 },
};
/** The step of `makeStep` as a native result. */
const COMPLETED = {
  kind: 'ok',
  finishReason: 'stop',
  toolCalls: [],
  content: [{ type: 'text', text: 't' }],
  responseMessages: MESSAGES,
  ...COUNTED,
  cost: { state: 'known', value: '0.5' },
  cleanup: 'confirmed',
};
/** The same step when its output is not used. */
const FAILED_AFTER_REPLY = {
  kind: 'error',
  transient: false,
  finishReason: 'stop',
  ...COUNTED,
  cost: { state: 'known', value: '0.5' },
  cleanup: 'confirmed',
};

/** A completed step, by the fields the mapper reads. */
function makeStep(changes: object = {}): object {
  return {
    finishReason: 'stop',
    rawFinishReason: 'stop',
    text: 't',
    toolCalls: [],
    content: [{ type: 'text', text: 't' }],
    response: { messages: MESSAGES },
    usage: USAGE,
    providerMetadata: { openrouter: { usage: { cost: 0.5 } } },
    ...changes,
  };
}

function makeApiError(isRetryable: boolean, statusCode?: number) {
  return new APICallError({
    message: 'x',
    url: 'u',
    requestBodyValues: {},
    isRetryable,
    ...(statusCode !== undefined && { statusCode }),
  });
}

/** Maps what the SDK handed over, for a request that may ask for an output. */
async function map(
  read: { step?: object; failure?: unknown; cleanup?: string },
  request: object = stepRequest(),
): Promise<unknown> {
  const result: unknown = await Reflect.apply(toNativeResult, undefined, [
    request,
    { cleanup: 'confirmed', ...read },
  ]);
  return result;
}

/** A request whose output parses with `parse`, and the texts it was given. */
function makeParsing(parse: () => Promise<unknown>) {
  const parsed: string[] = [];
  const parseCompleteOutput = async ({ text }: { text: string }) => {
    parsed.push(text);
    return await parse();
  };
  return {
    parsed,
    request: { ...stepRequest(), output: { parseCompleteOutput } },
  };
}

test.each([{ cleanup: 'confirmed' }, { cleanup: 'unconfirmed' }])(
  'MOD-12 MOD-18 MOD-19 MOD-21 a completed step is mapped with its text, messages, counts and cost, and the cleanup $cleanup',
  async ({ cleanup }) => {
    const result = await map({ step: makeStep(), cleanup });

    expect(result).toStrictEqual({ ...COMPLETED, cleanup });
  },
);

test.each([
  {
    finishReason: 'stop',
    rawFinishReason: 'stop',
    carried: { object: { label: 'ok' } },
    texts: ['t'],
  },
  {
    finishReason: 'tool-calls',
    rawFinishReason: 'tool_calls',
    carried: {},
    texts: [],
  },
])(
  'MOD-51 a step that finishes with $finishReason carries $carried, parsed from $texts',
  async ({ finishReason, rawFinishReason, carried, texts }) => {
    const { request, parsed } = makeParsing(
      async () => await Promise.resolve({ label: 'ok' }),
    );

    const result = await map(
      { step: makeStep({ finishReason, rawFinishReason }) },
      request,
    );

    expect(result).toStrictEqual({ ...COMPLETED, finishReason, ...carried });
    expect(parsed).toStrictEqual(texts);
  },
);

test('MOD-21 MOD-52 a reply whose object does not parse is an error that keeps its finish reason, counts and cost', async () => {
  const { request } = makeParsing(
    async () => await Promise.reject(new Error('no')),
  );

  const result = await map({ step: makeStep() }, request);

  expect(result).toStrictEqual(FAILED_AFTER_REPLY);
});

test('MOD-21 MOD-168 a failure after the completed step is an error that keeps what the step stated', async () => {
  const failure = new Error('connection lost');

  const result = await map({ step: makeStep(), failure });

  expect(result).toStrictEqual(FAILED_AFTER_REPLY);
});

test('MOD-121 a refused response after the completed step also keeps its status', async () => {
  const failure = makeApiError(true, 503);

  const result = await map({ step: makeStep(), failure });

  expect(result).toStrictEqual({
    ...FAILED_AFTER_REPLY,
    transient: true,
    status: 503,
  });
});

test.each([
  {
    failure: makeApiError(true, 429),
    stated: { transient: true, status: 429 },
  },
  {
    failure: makeApiError(true, 503),
    stated: { transient: true, status: 503 },
  },
  {
    failure: makeApiError(false, 400),
    stated: { transient: false, status: 400 },
  },
  { failure: makeApiError(true), stated: { transient: true } },
  { failure: new Error('x'), stated: { transient: false } },
  { failure: undefined, stated: { transient: false } },
])(
  'MOD-117 MOD-121 MOD-122 MOD-123 the failure $failure without a completed step states only $stated',
  async ({ failure, stated }) => {
    const result = await map({ failure, cleanup: 'unconfirmed' });

    expect(result).toStrictEqual({
      kind: 'error',
      quantity: ABSENT,
      cost: ABSENT,
      cleanup: 'unconfirmed',
      ...stated,
    });
  },
);

test('MOD-14 MOD-123 a step whose provider stated no finish reason carries none', async () => {
  const step = makeStep({ finishReason: 'other', rawFinishReason: undefined });

  const result = await map({ step });

  expect(result).toStrictEqual({ ...COMPLETED, finishReason: undefined });
});

test.each([
  { usage: { totalTokens: -1 }, quantity: { state: 'unresolved' } },
  { usage: { totalTokens: 1.5 }, quantity: { state: 'unresolved' } },
  { usage: { totalTokens: 2 ** 53 }, quantity: { state: 'unresolved' } },
  { usage: { totalTokens: Number.NaN }, quantity: { state: 'unresolved' } },
  { usage: { totalTokens: Infinity }, quantity: { state: 'unresolved' } },
  { usage: undefined, quantity: ABSENT },
  { usage: {}, quantity: ABSENT },
  { usage: { totalTokens: 0 }, quantity: ABSENT },
  {
    usage: { totalTokens: 0, raw: {} },
    quantity: { state: 'known', value: 0 },
  },
  {
    usage: { totalTokens: 0, inputTokenDetails: { noCacheTokens: 0 } },
    quantity: { state: 'known', value: 0 },
  },
  { usage: { totalTokens: 7 }, quantity: { state: 'known', value: 7 } },
])(
  'MOD-116 MOD-117 the token total of $usage is $quantity',
  ({ usage, quantity }) => {
    const read: unknown = Reflect.apply(quantityFromUsage, undefined, [usage]);

    expect(read).toStrictEqual(quantity);
  },
);

test.each([
  {
    raw: {
      prompt_tokens: 10,
      completion_tokens: 5,
      prompt_tokens_details: { cached_tokens: 8 },
      completion_tokens_details: { reasoning_tokens: 2 },
    },
    tokens: { input: 10, output: 5, cachedInput: 8, reasoning: 2 },
  },
  {
    raw: { prompt_tokens: 10, completion_tokens: 5 },
    tokens: { input: 10, output: 5 },
  },
  { raw: { prompt_tokens: 0 }, tokens: { input: 0 } },
  { raw: { total_tokens: 7, completion_tokens: 3 }, tokens: { output: 3 } },
  { raw: { prompt_tokens: -1 }, tokens: {} },
  { raw: { prompt_tokens: 1.5 }, tokens: {} },
  { raw: { prompt_tokens: '3' }, tokens: {} },
  { raw: { prompt_tokens: 2 ** 53 }, tokens: {} },
  { raw: { prompt_tokens: null }, tokens: {} },
  { raw: undefined, tokens: {} },
  { raw: null, tokens: {} },
  { raw: 'x', tokens: {} },
])(
  'MOD-19 MOD-41 MOD-117 the counts of the provider’s usage $raw are $tokens',
  ({ raw, tokens }) => {
    const read: unknown = Reflect.apply(tokensFromUsage, undefined, [{ raw }]);

    expect(read).toStrictEqual(tokens);
  },
);

test('MOD-19 MOD-117 counts that only the SDK states are not taken', () => {
  const { raw: _, ...usage } = USAGE;

  const tokens: unknown = Reflect.apply(tokensFromUsage, undefined, [usage]);

  expect(tokens).toStrictEqual({});
});

test('MOD-117 without a usage there is no count', () => {
  const tokens = tokensFromUsage(undefined);

  expect(tokens).toStrictEqual({});
});

test.each([
  { usage: 'x', cost: ABSENT },
  { usage: {}, cost: ABSENT },
  { usage: { cost: null }, cost: ABSENT },
  { usage: Object.assign([], { cost: 1 }), cost: ABSENT },
  { usage: { cost: -1 }, cost: { state: 'unresolved' } },
  { usage: { cost: 'abc' }, cost: { state: 'unresolved' } },
  { usage: { cost: '0.5' }, cost: { state: 'unresolved' } },
  { usage: { cost: Number.NaN }, cost: { state: 'unresolved' } },
  { usage: { cost: Infinity }, cost: { state: 'unresolved' } },
  { usage: { cost: 0.5 }, cost: { state: 'known', value: '0.5' } },
  { usage: { cost: 0 }, cost: { state: 'known', value: '0' } },
])('MOD-88 MOD-122 the cost stated in $usage is $cost', ({ usage, cost }) => {
  const read: unknown = Reflect.apply(costFromMetadata, undefined, [
    { openrouter: { usage } },
  ]);

  expect(read).toStrictEqual(cost);
});

test('MOD-122 without provider metadata no cost is stated', () => {
  const cost = costFromMetadata(undefined);

  expect(cost).toStrictEqual(ABSENT);
});

test('MOD-13 MOD-98 native calls are read in order as their id, name and input, marked only when dynamic or invalid', () => {
  const call = { toolCallId: 'c', toolName: 'n', input: 1 };
  const other = { toolCallId: 'd', toolName: 'm', input: 2 };

  const read: unknown = Reflect.apply(toNativeToolCalls, undefined, [
    [
      { ...call, output: 'secret', dynamic: false, invalid: false },
      { ...other, output: 'secret', dynamic: true, invalid: true },
    ],
  ]);

  expect(read).toStrictEqual([
    call,
    { ...other, dynamic: true, invalid: true },
  ]);
});

test('MOD-107 MOD-108 a content part keeps its type and text, and for a call its id and provider metadata', () => {
  const providerMetadata = { openrouter: {} };

  const read: unknown = Reflect.apply(toNativeContent, undefined, [
    [
      { type: 'text', text: 'a', providerMetadata },
      { type: 'reasoning', text: 'r' },
      { type: 'tool-call', toolCallId: 'c', providerMetadata, input: 1 },
      { type: 'tool-call', toolCallId: 'd' },
      { type: 'tool-error', toolCallId: 'e' },
    ],
  ]);

  expect(read).toStrictEqual([
    { type: 'text', text: 'a' },
    { type: 'reasoning', text: 'r' },
    { type: 'tool-call', toolCallId: 'c', providerMetadata },
    { type: 'tool-call', toolCallId: 'd' },
    { type: 'tool-error' },
  ]);
});

test('MOD-188 an error answer that refuses the account is mapped to its status and reason alone', async () => {
  const failure = new APICallError({
    message: 'x',
    url: 'u',
    requestBodyValues: {},
    statusCode: 402,
    responseBody:
      '{"error":{"metadata":{"limit_source":"openrouter_in_flight_budget"}}}',
  });

  await expect(map({ failure })).resolves.toStrictEqual({
    kind: 'error',
    transient: false,
    status: 402,
    accountRefusal: 'in_flight_budget',
    quantity: ABSENT,
    cost: ABSENT,
    cleanup: 'confirmed',
  });
});
