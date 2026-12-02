import assert from 'node:assert/strict';
import test from 'node:test';

import { inferenceRoute } from '../../dist/index.js';
import { MAX_RESPONSE_BODY_BYTES } from '../../dist/providers/openrouter/decimal.js';
import { createTransport } from '../../dist/providers/openrouter/transport.js';

const CANARY_SECRET = 'canary-sk-openrouter-DEADBEEF-not-real';
const DEFAULT_TIMEOUT_MS = 20_000;
const SENSITIVE_PROMPT = 'SECRET_PROMPT_LEAK_TEST_42';
const POST_BODY = JSON.stringify({
  model: 'openai/gpt-4o-mini',
  messages: [{ role: 'user', content: SENSITIVE_PROMPT }],
});

const VALID_TERMINAL_RESPONSE = JSON.stringify({
  id: 'gen-transport-ok',
  model: 'openai/gpt-4o-mini',
  provider: 'OpenAI',
  usage: {
    prompt_tokens: 10,
    completion_tokens: 5,
    total_tokens: 15,
    cost: 0.00001,
  },
  choices: [
    {
      finish_reason: 'stop',
      message: {
        content: '{"answer":"transport-ok"}',
      },
    },
  ],
});

let globalFetchCalls = 0;
const priorGlobalFetch = globalThis.fetch;
globalThis.fetch = () => {
  globalFetchCalls += 1;
  throw new Error('global fetch must not be called');
};

test.after(() => {
  globalThis.fetch = priorGlobalFetch;
});

function encoder() {
  return new TextEncoder();
}

function responseFromChunks(chunks, init = {}) {
  const status = init.status ?? 200;
  const headers = init.headers ?? new Headers();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
  return new Response(stream, { status, headers });
}

function observationText(value) {
  return JSON.stringify(value);
}

function assertNoSecrets(value) {
  const text = observationText(value);
  assert.ok(!text.includes(CANARY_SECRET));
  assert.ok(!text.includes(SENSITIVE_PROMPT));
  assert.ok(!text.includes(VALID_TERMINAL_RESPONSE));
}

test('fake fetch uses exact POST URL headers body redirect error and one call', async () => {
  let calls = 0;
  const fakeFetch = async (url, options) => {
    calls += 1;
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(url, inferenceRoute.origin);
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.body, POST_BODY);
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.equal(options.headers.Authorization, `Bearer ${CANARY_SECRET}`);
    return responseFromChunks([encoder().encode(VALID_TERMINAL_RESPONSE)], {
      headers: new Headers({ 'x-generation-id': 'gen-transport-ok' }),
    });
  };

  const post = createTransport(fakeFetch, CANARY_SECRET);
  const result = await post({
    body: POST_BODY,
    expectedPhase: 'terminal',
    recipe: 'direct.v1',
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });

  assert.equal(calls, 1);
  assert.equal(result.observation.kind, 'known-valid');
  assert.equal(globalFetchCalls, 0);
  assertNoSecrets(result);
});

test('caller cancellation yields unknown without retry', async () => {
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    await new Promise(() => {});
  };
  const controller = new AbortController();
  controller.abort();
  const post = createTransport(fakeFetch, CANARY_SECRET);
  const result = await post({
    body: POST_BODY,
    expectedPhase: 'terminal',
    recipe: 'direct.v1',
    timeoutMs: DEFAULT_TIMEOUT_MS,
    signal: controller.signal,
  });
  assert.equal(calls, 0);
  assert.equal(result.observation.kind, 'unknown');
  assert.equal(result.httpStatus, null);
  assertNoSecrets(result);
});

test('transport deadline aborts hanging fetch once', { timeout: 5_000 }, async () => {
  let calls = 0;
  let abortObserved = false;
  const fakeFetch = async (_url, options) => {
    calls += 1;
    return await new Promise((resolve, reject) => {
      if (options.signal === undefined) {
        reject(new Error('missing abort signal'));
        return;
      }
      options.signal.addEventListener('abort', () => {
        abortObserved = true;
        reject(new DOMException('aborted', 'AbortError'));
      });
    });
  };
  const post = createTransport(fakeFetch, CANARY_SECRET);
  const result = await post({
    body: POST_BODY,
    expectedPhase: 'terminal',
    recipe: 'direct.v1',
    timeoutMs: 100,
  });
  assert.equal(calls, 1);
  assert.ok(abortObserved);
  assert.equal(result.observation.kind, 'unknown');
  assertNoSecrets(result);
});

test('invalid timeoutMs skips fetch and yields unknown', async () => {
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    throw new Error('fetch must not run');
  };
  const post = createTransport(fakeFetch, CANARY_SECRET);
  const invalidValues = [0, -1, 0.5, Number.NaN, 20_001];
  for (const timeoutMs of invalidValues) {
    const result = await post({
      body: POST_BODY,
      expectedPhase: 'terminal',
      recipe: 'direct.v1',
      timeoutMs,
    });
    assert.equal(result.observation.kind, 'unknown');
    assert.equal(result.httpStatus, null);
    assertNoSecrets(result);
  }
  assert.equal(calls, 0);
});

test('chunked overflow over 65536 bytes yields unknown', async () => {
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    const chunkSize = 16_384;
    const chunks = [];
    for (let index = 0; index < 5; index += 1) {
      chunks.push(new Uint8Array(chunkSize).fill(0x61));
    }
    return responseFromChunks(chunks);
  };

  const post = createTransport(fakeFetch, CANARY_SECRET);
  const result = await post({
    body: POST_BODY,
    expectedPhase: 'terminal',
    recipe: 'direct.v1',
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
  assert.equal(calls, 1);
  assert.equal(result.observation.kind, 'unknown');
  assertNoSecrets(result);
});

test('chunked read preserves multibyte UTF-8 across chunk boundary', async () => {
  const bodyText = JSON.stringify({
    id: 'gen-transport-ok',
    model: 'openai/gpt-4o-mini',
    provider: 'OpenAI',
    usage: {
      prompt_tokens: 10,
      completion_tokens: 5,
      total_tokens: 15,
      cost: 0.00001,
    },
    choices: [
      {
        finish_reason: 'stop',
        message: {
          content: JSON.stringify({ answer: 'café ☕' }),
        },
      },
    ],
  });
  const bytes = encoder().encode(bodyText);
  const cafeBytes = encoder().encode('café');
  const splitAt = bytes.indexOf(cafeBytes[1]);
  assert.ok(splitAt > 0);
  const chunkA = bytes.subarray(0, splitAt);
  const chunkB = bytes.subarray(splitAt);

  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    return responseFromChunks([chunkA, chunkB], {
      headers: new Headers({ 'x-generation-id': 'gen-transport-ok' }),
    });
  };

  const post = createTransport(fakeFetch, CANARY_SECRET);
  const result = await post({
    body: POST_BODY,
    expectedPhase: 'terminal',
    recipe: 'direct.v1',
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
  assert.equal(calls, 1);
  assert.equal(result.observation.kind, 'known-valid');
  assertNoSecrets(result);
});

test('fatal UTF-8 in response body yields unknown', async () => {
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    return responseFromChunks([new Uint8Array([0xff, 0xfe, 0xfd])]);
  };
  const post = createTransport(fakeFetch, CANARY_SECRET);
  const result = await post({
    body: POST_BODY,
    expectedPhase: 'terminal',
    recipe: 'direct.v1',
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
  assert.equal(calls, 1);
  assert.equal(result.observation.kind, 'unknown');
  assertNoSecrets(result);
});

test('non-2xx without complete known metering is unknown not free', async () => {
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    return responseFromChunks([encoder().encode('{"error":"rate limit"}')], {
      status: 429,
    });
  };
  const post = createTransport(fakeFetch, CANARY_SECRET);
  const result = await post({
    body: POST_BODY,
    expectedPhase: 'terminal',
    recipe: 'direct.v1',
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
  assert.equal(calls, 1);
  assert.equal(result.httpStatus, 429);
  assert.equal(result.observation.kind, 'unknown');
  assert.equal(result.observation.partial.chargedMicrousd, null);
  assertNoSecrets(result);
});

test('non-2xx with known-invalid metering is preserved', async () => {
  const invalidRouteBody = JSON.stringify({
    id: 'gen-transport-bad-route',
    model: 'wrong/model',
    provider: 'Wrong',
    usage: {
      prompt_tokens: 10,
      completion_tokens: 5,
      total_tokens: 15,
      cost: 0.00001,
    },
    choices: [
      {
        finish_reason: 'stop',
        message: { content: '{"answer":"x"}' },
      },
    ],
  });
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    return responseFromChunks([encoder().encode(invalidRouteBody)], {
      status: 500,
      headers: new Headers({ 'x-generation-id': 'gen-transport-bad-route' }),
    });
  };
  const post = createTransport(fakeFetch, CANARY_SECRET);
  const result = await post({
    body: POST_BODY,
    expectedPhase: 'terminal',
    recipe: 'direct.v1',
    timeoutMs: DEFAULT_TIMEOUT_MS,
  });
  assert.equal(calls, 1);
  assert.equal(result.httpStatus, 500);
  assert.equal(result.observation.kind, 'known-invalid');
  assertNoSecrets(result);
});
