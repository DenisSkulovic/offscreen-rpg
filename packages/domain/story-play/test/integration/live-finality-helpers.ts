import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  createStepInvoker,
  createTransport,
  type OpenRouterGenerationReceipt,
} from '@offscreen/models/execution';
import {
  bindRun,
  financeTransaction,
  type RunRef,
} from '@offscreen/usage/composition';
import type { QualifiedSupplierCharge } from '@offscreen/usage/reconcile-held-generation';
import { z } from 'zod';
import {
  generateStep,
  type GenerateStepContext,
} from '../../src/writing/steps/generate-step.js';
import type { StepFacts } from '../../src/writing/steps/step-facts.js';
import { recordExecutor } from '../fixtures/rows.js';
import {
  closeAttemptOperation,
  type Harness,
} from './launch-admission.harness.js';
import {
  LIVE_POLICY,
  LIVE_ROUTE,
  type LiveActivateHarness,
} from './live-activate.harness.js';

export const COST = '0.00046365';

export const generationId = () => `gen-${randomUUID()}`;

export const qualifiedSupplier = (
  generationId: string,
): QualifiedSupplierCharge => ({
  generationId,
  amountLexeme: COST,
  inputTokens: 3031,
  outputTokens: 15,
});

export const qualifiedMetadata = (
  generationId: string,
): Extract<OpenRouterGenerationReceipt, { kind: 'ok' }> => ({
  kind: 'ok',
  generationId,
  model: LIVE_ROUTE.modelId,
  providerName: 'OpenAI',
  totalCostLexeme: COST,
  cancelled: false,
  finishReason: 'tool_calls',
  tokens: { prompt: 3031, completion: 15 },
  operationalFinality: 'qualified',
});

export const toolResponse = (
  generationId: string,
  opts: { promptTokens?: number; cost?: number } = {},
) => {
  const frames = [
    `data: ${JSON.stringify({
      id: generationId,
      object: 'chat.completion.chunk',
      choices: [
        { index: 0, delta: { role: 'assistant' }, finish_reason: null },
      ],
    })}\n\n`,
    `data: ${JSON.stringify({
      id: generationId,
      object: 'chat.completion.chunk',
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: [
              {
                index: 0,
                id: 'call-1',
                type: 'function',
                function: { name: 'write_file', arguments: '{"a":1}' },
              },
            ],
          },
          finish_reason: null,
        },
      ],
    })}\n\n`,
    `data: ${JSON.stringify({
      id: generationId,
      object: 'chat.completion.chunk',
      choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
    })}\n\n`,
  ];
  frames.push(
    `data: ${JSON.stringify({
      id: generationId,
      object: 'chat.completion.chunk',
      choices: [],
      usage: {
        prompt_tokens: opts.promptTokens ?? 3031,
        completion_tokens: 15,
        total_tokens: (opts.promptTokens ?? 3031) + 15,
        cost: opts.cost ?? 0.00046365,
      },
    })}\n\n`,
  );
  frames.push('data: [DONE]\n\n');
  return new Response(frames.join(''), {
    status: 200,
    headers: {
      'content-type': 'text/event-stream',
      'x-generation-id': generationId,
    },
  });
};

export async function createTestInvoker(
  generationId: string,
  opts: { promptTokens?: number; cost?: number } = {},
): Promise<GenerateStepContext['invoker']> {
  return createStepInvoker({
    transport: await createTransport({
      kind: 'scripted',
      script: () => toolResponse(generationId, opts),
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
}

export const stepContext = (
  h: LiveActivateHarness,
  lane: Awaited<ReturnType<typeof launched>>,
  lookup: NonNullable<GenerateStepContext['generationLookup']>,
  invoker: GenerateStepContext['invoker'],
): GenerateStepContext => ({
  db: h.db,
  policy: lane.deps.policy,
  funding: lane.deps.funding,
  liveAuthority: lane.deps.liveAuthority,
  generationLookup: lookup,
  invoker,
});

export async function closeLaunched(
  h: LiveActivateHarness,
  attemptId: string,
): Promise<void> {
  await closeAttemptOperation(h as unknown as Harness, attemptId);
}

export async function launched(h: LiveActivateHarness) {
  const who = await h.player('5000000');
  const q = await h.quote(who);
  const deps = h.missionLiveDeps(who, q);
  const admitted = await h.launch(who, q, deps, { openingPolicy: 'continue' });
  assert.equal(
    admitted.status,
    'admitted',
    JSON.stringify({ admitted, errors: h.errors }),
  );
  const [row] = await h.rows<{
    storyId: string;
    attemptId: string;
    operationId: string;
  }>(
    `select c.story_id as "storyId", a.id as "attemptId", a.usage_operation_id as "operationId"
       from story_play_command c join story_play_attempt a on a.id = c.attempt_id
      where c.command_key = $1`,
    [q.launchId],
  );
  const run: RunRef = {
    namespace: 'live-finality',
    workflowId: `wf-${row!.attemptId}`,
    runId: randomUUID(),
  };
  const bound = await financeTransaction(h.db, (tx, fin) =>
    bindRun(tx, fin, row!.operationId, run),
  );
  assert.equal(bound.status, 'committed');
  const executorRef = `exec-${randomUUID()}`;
  await recordExecutor(h.fx, row!.attemptId, executorRef);
  return { who, deps, ...row!, run, executorRef, stepIndex: 0 };
}

function stepRequest(
  lane: Awaited<ReturnType<typeof launched>>,
  stepSuffix: string,
) {
  lane.stepIndex += 1;
  return {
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
      stepId: `${lane.attemptId}:s${lane.stepIndex}`,
      logicalAttemptId: `${lane.attemptId}:s${lane.stepIndex}:t1`,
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
  };
}

export async function qualifiedGenerateStep(
  h: LiveActivateHarness,
  lane: Awaited<ReturnType<typeof launched>>,
  generationId: string,
  facts?: StepFacts,
) {
  return generateStep(
    {
      ...stepContext(
        h,
        lane,
        async () => qualifiedMetadata(generationId),
        await createTestInvoker(generationId),
      ),
    },
    stepRequest(lane, generationId.slice(-6)),
    facts,
  );
}

export async function heldGenerateStep(
  h: LiveActivateHarness,
  generationId: string,
  facts?: StepFacts,
) {
  const lane = await launched(h);
  const outcome = await generateStep(
    {
      ...stepContext(
        h,
        lane,
        async () => ({ kind: 'unresolved', reason: 'missing-total-cost' }),
        await createTestInvoker(generationId),
      ),
    },
    stepRequest(lane, 'held'),
    facts,
  );
  assert.deepEqual(await outcome, { kind: 'unknown', code: 'pending' });
  return { ...lane, generationId };
}

export function assertLiveLaneAuthority(
  lane: Awaited<ReturnType<typeof launched>>,
) {
  assert.equal(LIVE_ROUTE.transport, 'live');
  assert.equal(lane.deps.policy.initialization.transport, 'live');
  assert.ok(lane.deps.liveAuthority);
  assert.ok(lane.deps.funding);
  assert.equal(
    lane.deps.policy.initialization.capMicrousd,
    LIVE_POLICY.initialization.capMicrousd,
  );
}
