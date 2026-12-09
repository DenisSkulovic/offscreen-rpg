// LIVE-FINALITY-01 provider-free transport-to-settlement proof. Requires DB_TEST_ADMIN_URL; serial.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createStepInvoker,
  createTransport,
  lookupOpenRouterGeneration,
  type OpenRouterGenerationReceipt,
} from '@offscreen/models/execution';
import {
  createLiveActivateHarness,
  LIVE_ROUTE,
} from './live-activate.harness.js';
import {
  COST,
  assertLiveLaneAuthority,
  closeLaunched,
  createTestInvoker,
  generationId,
  heldGenerateStep,
  launched,
  qualifiedGenerateStep,
  qualifiedMetadata,
  stepContext,
  toolResponse,
} from './live-finality-helpers.js';
import {
  generateStep,
  type GenerateStepContext,
} from '../../src/writing/steps/generate-step.js';
import { createStepFacts } from '../../src/writing/steps/step-facts.js';
import { z } from 'zod';

test('live lane authority uses exchange-bound evidence, not scripted final settlement', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const lane = await launched(h);
  assertLiveLaneAuthority(lane);
  await generateStep(
    {
      ...stepContext(
        h,
        lane,
        async () => ({ kind: 'unresolved', reason: 'missing-total-cost' }),
        await createTestInvoker(id),
      ),
    },
    {
      storyId: lane.storyId,
      attemptId: lane.attemptId,
      userId: lane.who.actor.userId,
      executorRef: lane.executorRef,
      run: lane.run,
      operationId: lane.operationId,
      try: 1,
      signal: new AbortController().signal,
      tools: {
        toolsFor: () => ({
          write_file: {
            description: 'write',
            inputSchema: z.strictObject({ a: z.number() }),
          },
        }),
      },
      request: {
        operationRef: `${lane.attemptId}:r:${lane.attemptId}`,
        stepId: `${lane.attemptId}:live-auth`,
        logicalAttemptId: `${lane.attemptId}:live-auth:t1`,
        instructions: 'write',
        messages: [{ role: 'user' as const, content: 'go' }],
        exposure: ['write_file'],
        finalOnly: false,
        terminal: { tool: 'write_file' },
        remaining: {
          deadlineAt: Date.now() + 60_000,
          inputTokens: 4096,
          outputTokens: 4096,
        },
      },
    },
  );
  const finals = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_observation o
       join usage_attempt a on a.id = o.attempt_id
      where a.operation_id = $1 and o.kind = 'final_charge'`,
    [lane.operationId],
  );
  assert.equal(
    finals[0]!.n,
    0,
    'unqualified live evidence must not final-charge',
  );
  await closeLaunched(h, lane.attemptId);
});

test('qualified supplier metadata settles exactly once through generateStep', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const lane = await launched(h);
  assertLiveLaneAuthority(lane);
  const facts = createStepFacts();
  const observation = await qualifiedGenerateStep(h, lane, id, facts);
  assert.equal((await observation).kind, 'proposals');
  const attempts = await h.rows<{
    state: string;
    actual: string | null;
    effect: string;
  }>(
    `select state, actual_usd::text as actual, provider_effect_id as effect
       from usage_attempt where operation_id = $1`,
    [lane.operationId],
  );
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0]!.state, 'settled');
  assert.equal(attempts[0]!.effect, id);
  assert.equal(attempts[0]!.actual, COST);
  // The trace facts say what Usage booked, no more.
  assert.equal(facts.dispatch, 'sent');
  assert.equal(facts.settlement, 'compatible');
  assert.equal(facts.costUsd, attempts[0]!.actual);
  assert.equal(facts.inputTokens, 3031);
  assert.equal(facts.outputTokens, 15);
  const finals = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_observation o
       join usage_attempt a on a.id = o.attempt_id
      where a.operation_id = $1 and o.kind = 'final_charge'`,
    [lane.operationId],
  );
  assert.equal(finals[0]!.n, 1);
  await closeLaunched(h, lane.attemptId);
});

test('unqualified supplier metadata keeps the reservation held', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const facts = createStepFacts();
  const lane = await heldGenerateStep(h, id, facts);
  assert.equal(facts.dispatch, 'sent');
  assert.notEqual(facts.settlement, 'compatible');
  assert.equal(facts.costUsd, undefined);
  const booked = await h.rows<{ actual: string | null }>(
    `select actual_usd::text as actual from usage_attempt where operation_id = $1`,
    [lane.operationId],
  );
  assert.deepEqual(
    booked.map((row) => row.actual),
    [null],
  );
  await closeLaunched(h, lane.attemptId);
});

test('contradictory stream measurements block qualified final settlement', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const lane = await launched(h);
  const facts = createStepFacts();
  const outcome = await generateStep(
    {
      ...stepContext(
        h,
        lane,
        async () => qualifiedMetadata(id),
        await createTestInvoker(id, { promptTokens: 1 }),
      ),
    },
    {
      storyId: lane.storyId,
      attemptId: lane.attemptId,
      userId: lane.who.actor.userId,
      executorRef: lane.executorRef,
      run: lane.run,
      operationId: lane.operationId,
      try: 1,
      signal: new AbortController().signal,
      tools: {
        toolsFor: () => ({
          write_file: {
            description: 'write',
            inputSchema: z.strictObject({ a: z.number() }),
          },
        }),
      },
      request: {
        operationRef: `${lane.attemptId}:r:${lane.attemptId}`,
        stepId: `${lane.attemptId}:conflict`,
        logicalAttemptId: `${lane.attemptId}:conflict:t1`,
        instructions: 'write',
        messages: [{ role: 'user' as const, content: 'go' }],
        exposure: ['write_file'],
        finalOnly: false,
        terminal: { tool: 'write_file' },
        remaining: {
          deadlineAt: Date.now() + 60_000,
          inputTokens: 4096,
          outputTokens: 4096,
        },
      },
    },
    facts,
  );
  assert.deepEqual(await outcome, { kind: 'unknown', code: 'pending' });
  // Contradicted evidence yields no charge and no token counts that conflict with metadata.
  assert.equal(facts.costUsd, undefined);
  assert.equal(facts.inputTokens, undefined);
  assert.equal(facts.outputTokens, undefined);
  const [row] = await h.rows<{ state: string }>(
    `select state from usage_attempt where operation_id = $1`,
    [lane.operationId],
  );
  assert.ok(
    row!.state === 'dispatch_committed' || row!.state === 'uncertain',
    row!.state,
  );
  await closeLaunched(h, lane.attemptId);
});

test('explicit zero cost remains distinct from missing cost', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const lane = await launched(h);
  const zero: Extract<OpenRouterGenerationReceipt, { kind: 'ok' }> = {
    ...qualifiedMetadata(id),
    totalCostLexeme: '0',
  };
  await generateStep(
    {
      ...stepContext(
        h,
        lane,
        async () => zero,
        await createTestInvoker(id, { cost: 0 }),
      ),
    },
    {
      storyId: lane.storyId,
      attemptId: lane.attemptId,
      userId: lane.who.actor.userId,
      executorRef: lane.executorRef,
      run: lane.run,
      operationId: lane.operationId,
      try: 1,
      signal: new AbortController().signal,
      tools: {
        toolsFor: () => ({
          write_file: {
            description: 'write',
            inputSchema: z.strictObject({ a: z.number() }),
          },
        }),
      },
      request: {
        operationRef: `${lane.attemptId}:r:${lane.attemptId}`,
        stepId: `${lane.attemptId}:zero`,
        logicalAttemptId: `${lane.attemptId}:zero:t1`,
        instructions: 'write',
        messages: [{ role: 'user' as const, content: 'go' }],
        exposure: ['write_file'],
        finalOnly: false,
        terminal: { tool: 'write_file' },
        remaining: {
          deadlineAt: Date.now() + 60_000,
          inputTokens: 4096,
          outputTokens: 4096,
        },
      },
    },
  );
  const [row] = await h.rows<{ actual: string | null }>(
    `select actual_usd::text as actual from usage_attempt where operation_id = $1`,
    [lane.operationId],
  );
  assert.equal(row!.actual, '0');
  await closeLaunched(h, lane.attemptId);
});

function qualifiedMetadataBody(
  id: string,
  overrides: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    data: {
      id,
      model: LIVE_ROUTE.modelId,
      provider_name: 'OpenAI',
      is_byok: false,
      cancelled: false,
      finish_reason: 'tool_calls',
      native_tokens_prompt: 3031,
      native_tokens_completion: 15,
      total_cost: 0.00046365,
      ...overrides,
    },
  });
}

test('generateStep settles after bounded lookup survives transient metadata gaps', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const lane = await launched(h);
  let lookupCalls = 0;
  let dispatchCalls = 0;
  const invoker = await createStepInvoker({
    transport: await createTransport({
      kind: 'scripted',
      script: () => {
        dispatchCalls += 1;
        return toolResponse(id);
      },
      baseURL: LIVE_ROUTE.endpoint,
      endpointPath: '/chat/completions',
      maxRequestBytes: 2 * 1024 * 1024,
      maxResponseBytes: 8 * 1024 * 1024,
      effectIdHeaders: ['x-generation-id'],
    }),
    model: LIVE_ROUTE.modelId,
    routing: {
      only: [LIVE_ROUTE.providerId],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
    },
    caps: {
      events: 200_000,
      textUnits: 1024 * 1024,
      metadataBytes: 512 * 1024,
      rawBytes: 8 * 1024 * 1024,
    },
  });
  const generationLookup: NonNullable<
    GenerateStepContext['generationLookup']
  > = (input) =>
    lookupOpenRouterGeneration(
      {
        apiKey: 'fixture-key',
        fetch: async () => {
          lookupCalls += 1;
          if (lookupCalls === 1) {
            return new Response('', { status: 404 });
          }
          if (lookupCalls === 2) {
            return new Response(
              qualifiedMetadataBody(id, { total_cost: undefined }),
              { status: 200 },
            );
          }
          return new Response(qualifiedMetadataBody(id), { status: 200 });
        },
      },
      {
        ...input,
        modelId: LIVE_ROUTE.modelId,
        providerId: LIVE_ROUTE.providerId,
      },
    );
  const observation = await generateStep(
    { ...stepContext(h, lane, generationLookup, invoker) },
    {
      storyId: lane.storyId,
      attemptId: lane.attemptId,
      userId: lane.who.actor.userId,
      executorRef: lane.executorRef,
      run: lane.run,
      operationId: lane.operationId,
      try: 1,
      signal: new AbortController().signal,
      tools: {
        toolsFor: () => ({
          write_file: {
            description: 'write',
            inputSchema: z.strictObject({ a: z.number() }),
          },
        }),
      },
      request: {
        operationRef: `${lane.attemptId}:r:${lane.attemptId}`,
        stepId: `${lane.attemptId}:delayed-meta`,
        logicalAttemptId: `${lane.attemptId}:delayed-meta:t1`,
        instructions: 'write',
        messages: [{ role: 'user' as const, content: 'go' }],
        exposure: ['write_file'],
        finalOnly: false,
        terminal: { tool: 'write_file' },
        remaining: {
          deadlineAt: Date.now() + 60_000,
          inputTokens: 4096,
          outputTokens: 4096,
        },
      },
    },
  );
  assert.equal(dispatchCalls, 1, 'exactly one physical supplier dispatch');
  assert.equal(lookupCalls, 3);
  assert.equal((await observation).kind, 'proposals');
  const [row] = await h.rows<{ actual: string | null; state: string }>(
    `select actual_usd::text as actual, state from usage_attempt where operation_id = $1`,
    [lane.operationId],
  );
  assert.equal(row!.state, 'settled');
  assert.equal(row!.actual, COST);
  await closeLaunched(h, lane.attemptId);
});

test('equivalent decimal stream and metadata amounts allow qualified settlement', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const lane = await launched(h);
  await generateStep(
    {
      ...stepContext(
        h,
        lane,
        async () => ({
          ...qualifiedMetadata(id),
          totalCostLexeme: '4.6365e-4',
        }),
        await createTestInvoker(id),
      ),
    },
    {
      storyId: lane.storyId,
      attemptId: lane.attemptId,
      userId: lane.who.actor.userId,
      executorRef: lane.executorRef,
      run: lane.run,
      operationId: lane.operationId,
      try: 1,
      signal: new AbortController().signal,
      tools: {
        toolsFor: () => ({
          write_file: {
            description: 'write',
            inputSchema: z.strictObject({ a: z.number() }),
          },
        }),
      },
      request: {
        operationRef: `${lane.attemptId}:r:${lane.attemptId}`,
        stepId: `${lane.attemptId}:decimal-equiv`,
        logicalAttemptId: `${lane.attemptId}:decimal-equiv:t1`,
        instructions: 'write',
        messages: [{ role: 'user' as const, content: 'go' }],
        exposure: ['write_file'],
        finalOnly: false,
        terminal: { tool: 'write_file' },
        remaining: {
          deadlineAt: Date.now() + 60_000,
          inputTokens: 4096,
          outputTokens: 4096,
        },
      },
    },
  );
  const [row] = await h.rows<{ actual: string | null; state: string }>(
    `select actual_usd::text as actual, state from usage_attempt where operation_id = $1`,
    [lane.operationId],
  );
  assert.equal(row!.state, 'settled');
  assert.equal(row!.actual, COST);
  await closeLaunched(h, lane.attemptId);
});
