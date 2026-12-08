// LIVE-FINALITY-01 provider-free transport-to-settlement proof. Requires DB_TEST_ADMIN_URL; serial.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OpenRouterGenerationReceipt } from '@offscreen/models/execution';
import { createLiveActivateHarness } from './live-activate.harness.js';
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
} from './live-finality-helpers.js';
import { generateStep } from '../../src/writing/steps/generate-step.js';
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
  assert.equal(finals[0]!.n, 0, 'unqualified live evidence must not final-charge');
  await closeLaunched(h, lane.attemptId);
});

test('qualified supplier metadata settles exactly once through generateStep', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const lane = await launched(h);
  assertLiveLaneAuthority(lane);
  const observation = await qualifiedGenerateStep(h, lane, id);
  assert.equal((await observation).kind, 'proposals');
  const attempts = await h.rows<{ state: string; actual: string | null; effect: string }>(
    `select state, actual_usd::text as actual, provider_effect_id as effect
       from usage_attempt where operation_id = $1`,
    [lane.operationId],
  );
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0]!.state, 'settled');
  assert.equal(attempts[0]!.effect, id);
  assert.equal(attempts[0]!.actual, COST);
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
  const lane = await heldGenerateStep(h, id);
  await closeLaunched(h, lane.attemptId);
});

test('contradictory stream measurements block qualified final settlement', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const lane = await launched(h);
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
  );
  assert.deepEqual(await outcome, { kind: 'unknown', code: 'pending' });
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