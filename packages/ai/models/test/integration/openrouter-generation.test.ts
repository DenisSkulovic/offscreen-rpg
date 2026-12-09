// Provider-free OpenRouter generation metadata lookup contract.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  lookupOpenRouterGeneration,
  openRouterMetadataProviderMatchesRoute,
  OPENROUTER_GENERATION_ENDPOINT,
  parseOpenRouterGenerationBody,
  usdDecimalLexemesEqual,
  validateUsdDecimalLexeme,
} from '../../dist/execution/index.js';

const EXPECT = {
  generationId: 'gen-test-abc',
  modelId: 'openai/gpt-4o-mini',
  providerId: 'openai',
} as const;

const METADATA_PROVIDER_NAME = 'OpenAI';

const okBody = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    data: {
      id: EXPECT.generationId,
      model: EXPECT.modelId,
      provider_name: METADATA_PROVIDER_NAME,
      is_byok: false,
      cancelled: false,
      finish_reason: 'tool_calls',
      native_tokens_prompt: 10,
      native_tokens_completion: 5,
      total_cost: 0.00012345,
      ...overrides,
    },
  });

const lookup = (
  fetchImpl: typeof fetch,
  body = okBody(),
  status = 200,
  deadlineAtMs = Date.now() + 10_000,
) =>
  lookupOpenRouterGeneration(
    { apiKey: 'fixture-key', fetch: fetchImpl },
    { ...EXPECT, deadlineAtMs },
  );

test('parses total_cost lexeme via JSON reviver context', () => {
  const parsed = parseOpenRouterGenerationBody(
    '{"data":{"total_cost":0.000123450}}',
  ) as { data: { total_cost: { lexeme: string } } };
  assert.equal(parsed.data.total_cost.lexeme, '0.000123450');
  assert.equal(validateUsdDecimalLexeme('0'), '0');
});

test('compares equivalent USD decimal lexemes exactly', () => {
  assert.equal(usdDecimalLexemesEqual('0.00046365', '4.6365e-4'), true);
  assert.equal(usdDecimalLexemesEqual('0.00046365', '0.00046366'), false);
});

test('uses a fixed generation URL and encodes the id', async () => {
  let seen = '';
  await lookup(async (input) => {
    seen = String(input);
    return new Response(okBody(), { status: 200 });
  });
  assert.equal(
    seen,
    `${OPENROUTER_GENERATION_ENDPOINT}?id=${encodeURIComponent(EXPECT.generationId)}`,
  );
});

test('accepts explicit zero total_cost lexeme', async () => {
  const result = await lookup(
    async () => new Response(okBody({ total_cost: 0 }), { status: 200 }),
  );
  assert.equal(result.kind, 'ok');
  if (result.kind === 'ok') {
    assert.equal(result.totalCostLexeme, '0');
  }
});

test('refuses missing, malformed and truncated responses', async () => {
  assert.equal(
    (
      await lookup(
        async () =>
          new Response(okBody({ total_cost: undefined }), { status: 200 }),
      )
    ).kind,
    'unresolved',
  );
  assert.equal(
    (await lookup(async () => new Response('not-json', { status: 200 }))).kind,
    'unresolved',
  );
  const huge = 'x'.repeat(65 * 1024);
  assert.equal(
    (
      await lookup(
        async () => new Response(huge, { status: 200 }),
        okBody(),
        200,
      )
    ).kind,
    'unresolved',
  );
});

test('matches verified openai route slug to OpenAI metadata name', () => {
  assert.equal(
    openRouterMetadataProviderMatchesRoute('openai', 'OpenAI'),
    true,
  );
  assert.equal(
    openRouterMetadataProviderMatchesRoute('openai', 'openai'),
    false,
  );
  assert.equal(
    openRouterMetadataProviderMatchesRoute('openai', 'Anthropic'),
    false,
  );
  assert.equal(
    openRouterMetadataProviderMatchesRoute('same-slug', 'same-slug'),
    true,
  );
});

test('preserves total_cost JSON numeric lexeme from qualified lookup', async () => {
  const body = okBody({
    total_cost: 0.00046365,
    native_tokens_prompt: 3031,
    native_tokens_completion: 15,
  });
  const result = await lookup(async () => new Response(body, { status: 200 }));
  assert.equal(result.kind, 'ok');
  if (result.kind === 'ok') {
    assert.equal(result.totalCostLexeme, '0.00046365');
    assert.equal(result.operationalFinality, 'qualified');
    assert.equal(result.finishReason, 'tool_calls');
  }
});

test('refuses cancelled, nonterminal or incomplete supplier completion facts', async () => {
  for (const body of [
    okBody({ cancelled: true }),
    okBody({ cancelled: undefined }),
    okBody({ finish_reason: 'pending' }),
    okBody({ finish_reason: undefined }),
    okBody({ native_tokens_prompt: undefined }),
    okBody({ native_tokens_completion: undefined }),
  ]) {
    assert.equal(
      (await lookup(async () => new Response(body, { status: 200 }))).kind,
      'unresolved',
    );
  }
});

test('refuses wrong model, provider, id and BYOK', async () => {
  for (const body of [
    okBody({ model: 'other' }),
    okBody({ provider_name: 'Other' }),
    okBody({ provider_name: 'openai' }),
    okBody({ id: 'gen-other' }),
    okBody({ is_byok: true }),
  ]) {
    assert.equal(
      (await lookup(async () => new Response(body, { status: 200 }))).kind,
      'unresolved',
    );
  }
});

test('refuses redirects and immediate malformed responses', async () => {
  assert.equal(
    (
      await lookup(
        async () => Response.redirect('https://evil.invalid'),
        okBody(),
      )
    ).kind,
    'unresolved',
  );
  assert.equal(
    (await lookup(async () => new Response('not-json', { status: 404 }))).kind,
    'unresolved',
  );
});

test('refuses a slow lookup past the remaining step deadline', async () => {
  const result = await lookup(
    async (_input, init) => {
      await new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      });
      return new Response(okBody(), { status: 200 });
    },
    okBody(),
    200,
    Date.now() + 40,
  );
  assert.ok(
    result.reason === 'timeout' || result.reason === 'deadline-elapsed',
    result.reason,
  );
});

test('succeeds immediately with one metadata fetch when qualified', async () => {
  let calls = 0;
  const result = await lookup(async () => {
    calls += 1;
    return new Response(okBody(), { status: 200 });
  });
  assert.equal(calls, 1);
  assert.equal(result.kind, 'ok');
  if (result.kind === 'ok') {
    assert.equal(result.diagnostic?.lookupAttempts, '1');
  }
});

test('retries transient 404 then incomplete metadata before qualified success', async () => {
  let calls = 0;
  const result = await lookup(
    async () => {
      calls += 1;
      if (calls === 1) {
        return new Response('', { status: 404 });
      }
      if (calls === 2) {
        return new Response(okBody({ total_cost: undefined }), { status: 200 });
      }
      return new Response(
        okBody({
          total_cost: 0.00046365,
          native_tokens_prompt: 3031,
          native_tokens_completion: 15,
        }),
        { status: 200 },
      );
    },
    okBody(),
    200,
    Date.now() + 30_000,
  );
  assert.equal(result.kind, 'ok');
  assert.equal(calls, 3);
  if (result.kind === 'ok') {
    assert.equal(result.totalCostLexeme, '0.00046365');
    assert.equal(result.diagnostic?.boundedReason, 'qualified');
    assert.equal(result.diagnostic?.lookupAttempts, '3');
  }
});

test('stops retrying affirmative identity mismatch after one fetch', async () => {
  let calls = 0;
  const result = await lookup(
    async () => {
      calls += 1;
      return new Response(okBody({ id: 'gen-other' }), { status: 200 });
    },
    okBody(),
    200,
    Date.now() + 30_000,
  );
  assert.equal(result.kind, 'unresolved');
  assert.equal(calls, 1);
  if (result.kind === 'unresolved') {
    assert.equal(result.reason, 'identity-mismatch');
  }
});

test('remains unresolved after exhausting the retry budget', async () => {
  let calls = 0;
  const result = await lookup(
    async () => {
      calls += 1;
      return new Response('', { status: 404 });
    },
    okBody(),
    200,
    Date.now() + 30_000,
  );
  assert.equal(result.kind, 'unresolved');
  assert.equal(calls, 6);
  if (result.kind === 'unresolved') {
    assert.equal(result.reason, 'http-404');
    assert.equal(result.diagnostic?.lookupAttempts, '6');
  }
});

test('honours caller cancellation during lookup backoff', async () => {
  const controller = new AbortController();
  let calls = 0;
  const resultPromise = lookupOpenRouterGeneration(
    {
      apiKey: 'fixture-key',
      fetch: async () => {
        calls += 1;
        if (calls === 1) {
          return new Response('', { status: 404 });
        }
        return new Response(okBody(), { status: 200 });
      },
    },
    { ...EXPECT, deadlineAtMs: Date.now() + 30_000, signal: controller.signal },
  );
  setTimeout(() => controller.abort(), 5);
  const result = await resultPromise;
  assert.equal(result.kind, 'unresolved');
  if (result.kind === 'unresolved') {
    assert.equal(result.reason, 'lookup-cancelled');
  }
  assert.equal(calls, 1);
});
