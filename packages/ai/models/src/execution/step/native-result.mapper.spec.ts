import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  APICallError,
  NoObjectGeneratedError,
  type LanguageModelUsage,
} from 'ai';
import {
  costFromMetadata,
  toNativeContent,
  toNativeToolCalls,
  quantityFromUsage,
  tokensFromUsage,
  toNativeResult,
} from './native-result.mapper.js';
import { stepRequest } from '../../../test/fixtures/step.js';

const request = stepRequest();
const usage: LanguageModelUsage = {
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
const responseMessages = [{ role: 'assistant', content: 't' }];
const completed = (over: object = {}) => ({
  finishReason: 'stop',
  text: 't',
  toolCalls: [],
  content: [{ type: 'text', text: 't' }],
  response: { messages: responseMessages },
  usage,
  providerMetadata: { openrouter: { usage: { cost: 0.5 } } },
  ...over,
});
/** The mapping of a step as the SDK would hand it over, given here by the fields the mapper reads. */
const mapped = async (
  asked: object,
  step: object | undefined,
  failure: unknown,
  cleanup = 'confirmed',
): Promise<unknown> => {
  const result: unknown = await Reflect.apply(toNativeResult, undefined, [
    asked,
    { step, failure, cleanup },
  ]);
  return result;
};
const known = {
  quantity: { state: 'known', value: 7 },
  tokens: { input: 4, output: 3 },
};
const absent = { state: 'absent' };
const apiError = (statusCode: number | undefined, isRetryable: boolean) =>
  new APICallError({
    message: 'x',
    url: 'u',
    requestBodyValues: {},
    isRetryable,
    ...(statusCode === undefined ? {} : { statusCode }),
  });

test('MOD-12 MOD-19 MOD-21: a completed step is mapped with its counts, cost and messages', async () => {
  assert.deepEqual(
    await mapped(request, completed(), undefined, 'unconfirmed'),
    {
      kind: 'ok',
      finishReason: 'stop',
      toolCalls: [],
      content: [{ type: 'text', text: 't' }],
      responseMessages,
      ...known,
      cost: { state: 'known', value: '0.5' },
      cleanup: 'unconfirmed',
    },
  );
});

const withOutput = (
  parseCompleteOutput: (given: { text: string }) => unknown,
) => ({
  ...request,
  output: { parseCompleteOutput },
});

test('MOD-12 MOD-51: the object is parsed from the text of a stop only', async () => {
  const parsed: unknown[] = [];
  const asked = withOutput((given) => {
    parsed.push(given.text);
    return Promise.resolve({ label: 'ok' });
  });
  const read = (finishReason: string) =>
    mapped(asked, completed({ finishReason }), undefined);
  const base = {
    kind: 'ok',
    toolCalls: [],
    content: [{ type: 'text', text: 't' }],
    responseMessages,
    ...known,
    cost: { state: 'known', value: '0.5' },
    cleanup: 'confirmed',
  };
  assert.deepEqual(await read('stop'), {
    ...base,
    finishReason: 'stop',
    object: { label: 'ok' },
  });
  assert.deepEqual(await read('tool-calls'), {
    ...base,
    finishReason: 'tool-calls',
  });
  assert.deepEqual(parsed, ['t']);
});

test('MOD-21: a reply whose output does not parse keeps its stated cost and tokens', async () => {
  const asked = withOutput(() => Promise.reject(new Error('no')));
  assert.deepEqual(await mapped(asked, completed(), undefined), {
    kind: 'error',
    transient: false,
    quantity: absent,
    tokens: known.tokens,
    cost: { state: 'known', value: '0.5' },
    cleanup: 'confirmed',
  });
});

test('MOD-18 MOD-21: a failure is transient only when the API says retryable, and carries its status', async () => {
  const base = {
    kind: 'error',
    quantity: absent,
    cost: absent,
    cleanup: 'unconfirmed',
  };
  for (const [failure, transient, status] of [
    [apiError(429, true), true, 429],
    [apiError(503, true), true, 503],
    [apiError(400, false), false, 400],
    [apiError(undefined, true), true, undefined],
    [new Error('x'), false, undefined],
  ] as const) {
    assert.deepEqual(
      await mapped(request, completed(), failure, 'unconfirmed'),
      { ...base, transient, ...(status === undefined ? {} : { status }) },
    );
  }
  assert.deepEqual(await mapped(request, undefined, undefined), {
    ...base,
    transient: false,
    cleanup: 'confirmed',
  });
});

test('MOD-19: an object failure keeps its usage', async () => {
  const failure = new NoObjectGeneratedError({
    usage,
    response: { id: 'r', modelId: 'm', timestamp: new Date(0) },
    finishReason: 'stop',
  });
  assert.deepEqual(await mapped(request, undefined, failure), {
    kind: 'error',
    transient: false,
    ...known,
    cost: absent,
    cleanup: 'confirmed',
  });
});

const counted = (value: unknown): unknown =>
  Reflect.apply(quantityFromUsage, undefined, [value]);

test('MOD-19: a token count that is unsafe or negative is unresolved, and a zero the provider did not report is absent, never zero', () => {
  for (const totalTokens of [-1, 1.5, 2 ** 53, Number.NaN, Infinity]) {
    assert.deepEqual(counted({ totalTokens }), { state: 'unresolved' });
  }
  assert.deepEqual(counted(undefined), absent);
  assert.deepEqual(counted({}), absent);
  assert.deepEqual(counted({ totalTokens: 0 }), absent);
  for (const reported of [
    { totalTokens: 0, raw: {} },
    { totalTokens: 0, inputTokenDetails: { noCacheTokens: 0 } },
  ]) {
    assert.deepEqual(counted(reported), { state: 'known', value: 0 });
  }
  assert.deepEqual(counted({ totalTokens: 7 }), { state: 'known', value: 7 });
});

const tokens = (raw: unknown): unknown =>
  Reflect.apply(tokensFromUsage, undefined, [{ raw }]);

test('MOD-41: cached input and reasoning output are counted only where the provider reported them', () => {
  assert.deepEqual(
    tokens({
      prompt_tokens: 10,
      completion_tokens: 5,
      prompt_tokens_details: { cached_tokens: 8 },
      completion_tokens_details: { reasoning_tokens: 2 },
    }),
    { input: 10, output: 5, cachedInput: 8, reasoning: 2 },
  );
  assert.deepEqual(tokens({ prompt_tokens: 10, completion_tokens: 5 }), {
    input: 10,
    output: 5,
  });
});

test('MOD-19: a count that is not a nonnegative safe integer is not carried', () => {
  assert.deepEqual(tokens({ prompt_tokens: 0 }), { input: 0 });
  for (const bad of [-1, 1.5, '3', 2 ** 53, null]) {
    assert.deepEqual(tokens({ prompt_tokens: bad }), {});
  }
  for (const raw of [undefined, null, 'x']) {
    assert.deepEqual(tokens(raw), {});
  }
  assert.deepEqual(tokensFromUsage(undefined), {});
});

const cost = (stated: unknown): unknown =>
  Reflect.apply(costFromMetadata, undefined, [
    { openrouter: { usage: stated } },
  ]);

test('MOD-88: a malformed provider cost is unresolved, a missing or non-object one absent, a good one known', () => {
  for (const stated of [
    'x',
    {},
    { cost: null },
    Object.assign([], { cost: 1 }),
  ]) {
    assert.deepEqual(cost(stated), absent);
  }
  assert.deepEqual(costFromMetadata(undefined), absent);
  for (const bad of [-1, 'abc', '0.5', Number.NaN, Infinity]) {
    assert.deepEqual(cost({ cost: bad }), { state: 'unresolved' });
  }
  assert.deepEqual(cost({ cost: 0.5 }), { state: 'known', value: '0.5' });
  assert.deepEqual(cost({ cost: 0 }), { state: 'known', value: '0' });
});

test('MOD-13: a native call is read as its id, name and input, marked only when dynamic or invalid', () => {
  const call = { toolCallId: 'c', toolName: 'n', input: 1, output: 'secret' };
  const read: unknown = Reflect.apply(toNativeToolCalls, undefined, [
    [
      { ...call, dynamic: false, invalid: false },
      { ...call, dynamic: true, invalid: true },
    ],
  ]);
  const plain = { toolCallId: 'c', toolName: 'n', input: 1 };
  assert.deepEqual(read, [plain, { ...plain, dynamic: true, invalid: true }]);
});

test('MOD-15: a content part keeps its type, text, and for a call its id and provider metadata', () => {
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
  assert.deepEqual(read, [
    { type: 'text', text: 'a' },
    { type: 'reasoning', text: 'r' },
    { type: 'tool-call', toolCallId: 'c', providerMetadata },
    { type: 'tool-call', toolCallId: 'd' },
    { type: 'tool-error' },
  ]);
});
