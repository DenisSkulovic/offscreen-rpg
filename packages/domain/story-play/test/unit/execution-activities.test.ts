import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { AuthorityDenied } from '@offscreen/stories';
import { ApplicationFailure, CancelledFailure } from '@temporalio/common';
import { z } from 'zod';
import type { Db, Tx } from '@offscreen/db';
import {
  generateStep,
  StepUnacknowledged,
  type GenerateStepContext,
  type StepCustody,
} from '../../src/writing/steps/generate-step.js';
import {
  createActivities,
  type StoryPlayActivityDeps,
} from '../../src/activities/create-activities.js';
import type { ActivityReport } from '../../src/activities/types.js';
import { recordNotInvoked } from '../../src/writing/tool-effects/not-invoked.js';
import { installPreviewPublisher } from '../../src/inspection/live/preview.js';
import type { PreviewPublisher } from '../../src/writing/preview.js';
import { ReadObservationTracker } from '../../src/writing/tools/read-observations.js';
import {
  LIVE_OPENROUTER_CHAT_ENDPOINT,
  writerAdmissionPolicy,
} from '../../src/writing/route-policy.js';

const calls = [{ toolCallId: 'c1', toolName: 'write_file', input: { a: 1 } }];
const native = (cost: object) => ({
  kind: 'ok' as const,
  finishReason: 'tool-calls',
  toolCalls: calls,
  content: [{ type: 'tool-call', toolCallId: 'c1' }],
  responseMessages: [
    {
      role: 'assistant',
      content: [{ type: 'tool-call', ...calls[0] }],
    },
  ],
  quantity: { state: 'known' as const, value: 7 },
  cost,
  cleanup: 'confirmed' as const,
});
const KNOWN = { state: 'known', value: '0.01' };

/** Custody fakes that record their order; the Models lane between them is real. */
async function runStep(
  custody: Partial<Record<keyof StepCustody, unknown>> = {},
  cost: object = KNOWN,
  tokens?: object,
  preview?: PreviewPublisher,
  invoker?: Partial<GenerateStepContext['invoker']>,
) {
  const sent: unknown[] = [];
  const order: string[] = [];
  const settled: Record<string, unknown>[] = [];
  const committed = (value: unknown) => ({ status: 'committed', value });
  const fakes: Record<string, unknown> = {
    purposePolicyForStep: async () => ({
      maxOutputTokensPerStep: 65536,
    }),
    captureBodies: async (
      _db: unknown,
      _identity: unknown,
      bodies: unknown[],
    ) => bodies.map((_, i) => ({ digest: `d${i}`, erased: false })),
    prepareStableWire: async (
      _db: unknown,
      _invoker: unknown,
      request: unknown,
    ) => {
      sent.push(request);
      return {
        kind: 'stable',
        wire: { sha256: 'w', size: 1, bytes: new Uint8Array(1) },
      };
    },
    reserveStep: async (_db: unknown, _deps: unknown, input: unknown) => {
      sent.push(input);
      return committed({ kind: 'reserved', binding: {}, usageAttemptId: 'u' });
    },
    authorizeStep: async () => ({ kind: 'authorized', permit: {} }),
    releaseUnsentStep: async () => committed({ kind: 'released' }),
    storeResult: async () => ({ digest: 'r', erased: false }),
    settleStep: async (_db: unknown, input: Record<string, unknown>) => {
      settled.push(input);
      return committed({
        kind: 'settled',
        financialDisposition: 'compatible',
        status: 'proposals',
        reason: null,
      });
    },
    recordEffectId: async () => committed({}),
    consumePermit: () => ({ status: 'consumed' }),
    ...custody,
  };
  const traced = Object.fromEntries(
    Object.entries(fakes).map(([name, fake]) => [
      name,
      (...args: unknown[]) => {
        order.push(name);
        return (fake as (...a: unknown[]) => unknown)(...args);
      },
    ]),
  ) as unknown as StepCustody;
  const outcome = generateStep(
    {
      db: {} as Db,
      policy: {} as never,
      custody: traced,
      preview,
      invoker: {
        prepareWire: async () => {
          throw new Error('faked by custody');
        },
        invokeNative: async (request, ctx) => {
          sent.push(request);
          order.push('send');
          ctx.preview?.offer('delta', 5);
          assert.equal(ctx.consume(new Uint8Array(1)), true);
          await ctx.onEffectId('gen-1');
          return { ...native(cost), ...(tokens && { tokens }) } as never;
        },
        ...invoker,
      },
    },
    {
      storyId: 's',
      attemptId: 'a',
      userId: 'u',
      executorRef: 'e',
      run: { namespace: 'n', workflowId: 'w', runId: 'r' },
      operationId: 'op',
      try: 1,
      signal: new AbortController().signal,
      tools: {
        toolsFor: () => ({
          write_file: { inputSchema: z.strictObject({ a: z.number() }) },
        }),
      },
      request: {
        operationRef: 'a:r:a',
        stepId: 'a:s1',
        logicalAttemptId: 'a:s1:a1',
        instructions: 'write',
        messages: [{ role: 'user', content: 'go' }],
        exposure: ['write_file'],
        finalOnly: false,
        terminal: { tool: 'write_file' },
        remaining: {
          deadlineAt: Date.now() + 60_000,
          inputTokens: 10,
          outputTokens: 10,
        },
      },
    },
  );
  return { outcome, order, settled, sent };
}

test('a step captures, reserves, authorizes, sends once and settles in order', async () => {
  const { outcome, order, settled } = await runStep();
  assert.equal((await outcome).kind, 'proposals');
  assert.deepEqual(
    order.filter((name) => name !== 'consumePermit'),
    [
      'captureBodies',
      'purposePolicyForStep',
      'prepareStableWire',
      'reserveStep',
      'authorizeStep',
      'send',
      'recordEffectId',
      'storeResult',
      'settleStep',
    ],
  );
  assert.deepEqual(settled[0]!.evidence, {
    providerEffectId: 'gen-1',
    amountLexeme: '0.01',
    measurements: [],
  });
});

test('live writer policy carries the native input ceiling used when reserving a step', () => {
  const live = writerAdmissionPolicy({
    transport: 'live',
    routeId: 'live',
    routeVersion: '1',
    providerId: 'openai',
    modelId: 'openai/gpt-4o-mini',
    issuer: 'issuer',
    billingNamespace: 'billing',
    endpoint: LIVE_OPENROUTER_CHAT_ENDPOINT,
    priceVersion: 'p1',
    unitPrices: {
      inputMicrousdPerMillionTokens: '150000',
      outputMicrousdPerMillionTokens: '600000',
    },
    maxInputTokensPerStep: 128_000,
    maxOutputTokensPerStep: 8192,
    maxPhysicalDispatches: 16,
    capMicrousd: { initialization: '1', opening: '2', continuation: '3' },
  });
  assert.equal(live.opening.transport, 'live');
  assert.equal(live.opening.maxInputTokensPerStep, 128_000);
});

test('only a development deployment with a preview transport publishes anything', async () => {
  const published: string[] = [];
  const redis = {
    publish: async (channel: string) => void published.push(channel),
  };
  const db = {} as Db;
  for (const OFFSCREEN_DEPLOYMENT of ['production', 'staging', undefined]) {
    const preview = installPreviewPublisher(
      db,
      { OFFSCREEN_DEPLOYMENT } as never,
      redis,
    );
    assert.equal(preview, undefined);
    await (
      await runStep({}, KNOWN, undefined, preview)
    ).outcome;
  }
  const development = {
    OFFSCREEN_DEPLOYMENT: 'development-poc' as const,
    DEV_INSPECTORS: [],
  };
  assert.equal(installPreviewPublisher(db, development, undefined), undefined);
  // No designated inspector: installed, and still silent.
  await (
    await runStep(
      {},
      KNOWN,
      undefined,
      installPreviewPublisher(db, development, redis),
    )
  ).outcome;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(published, []);
});

test('a step offers its deltas to the installed preview under its own identity', async () => {
  const seen: unknown[] = [];
  const { outcome } = await runStep({}, KNOWN, undefined, {
    forStep: (target) => async (text) => {
      seen.push({ ...target, text });
      return true;
    },
  });
  assert.equal((await outcome).kind, 'proposals');
  assert.deepEqual(seen, [
    { storyId: 's', attemptId: 'a', stepId: 'a:s1', text: 'delta' },
  ]);
});

test('a pending preview publisher does not block generation or settlement', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let releasePublish!: (value: boolean) => void;
  const publishGate = new Promise<boolean>((resolve) => {
    releasePublish = resolve;
  });
  let publisherInvoked = false;
  const preview: PreviewPublisher = {
    forStep: () => async () => {
      publisherInvoked = true;
      return publishGate;
    },
  };
  try {
    const { outcome, settled } = await runStep({}, KNOWN, undefined, preview);
    assert.equal((await outcome).kind, 'proposals');
    assert.equal(publisherInvoked, true);
    assert.deepEqual(settled[0]!.evidence, {
      providerEffectId: 'gen-1',
      amountLexeme: '0.01',
      measurements: [],
    });
  } finally {
    releasePublish(true);
    t.mock.timers.reset();
  }
});

test('a rejecting preview publisher does not change generation or settlement', async () => {
  let publisherInvoked = false;
  const preview: PreviewPublisher = {
    forStep: () => async () => {
      publisherInvoked = true;
      throw new Error('preview broker failed');
    },
  };
  const { outcome, settled } = await runStep({}, KNOWN, undefined, preview);
  assert.equal((await outcome).kind, 'proposals');
  assert.equal(publisherInvoked, true);
  assert.deepEqual(settled[0]!.evidence, {
    providerEffectId: 'gen-1',
    amountLexeme: '0.01',
    measurements: [],
  });
});

test('the quoted output cap is on the checked wire and on the send', async () => {
  const { outcome, sent } = await runStep();
  await outcome;
  assert.deepEqual(
    sent.map((s) => (s as { maxOutputTokens: number }).maxOutputTokens),
    [10, 10, 10],
  );
});

test('a lower route output ceiling applies on the wire, quote and send', async () => {
  const { outcome, sent } = await runStep({
    purposePolicyForStep: async () => ({ maxOutputTokensPerStep: 3 }),
  });
  await outcome;
  assert.deepEqual(
    sent.map((s) => (s as { maxOutputTokens: number }).maxOutputTokens),
    [3, 3, 3],
  );
});

test('the remaining turn output budget still wins when it is lower', async () => {
  const { outcome, sent } = await runStep({
    purposePolicyForStep: async () => ({ maxOutputTokensPerStep: 100 }),
  });
  await outcome;
  assert.deepEqual(
    sent.map((s) => (s as { maxOutputTokens: number }).maxOutputTokens),
    [10, 10, 10],
  );
});

test('reported token counts reach settlement; an unreported one stays absent', async () => {
  const measurements = async (tokens: object) => {
    const { outcome, settled } = await runStep({}, KNOWN, tokens);
    await outcome;
    return (settled[0]!.evidence as { measurements: unknown }).measurements;
  };
  const input = { state: 'known', name: 'input_tokens', value: '4' };
  assert.deepEqual(await measurements({ input: 4, output: 0 }), [
    input,
    { state: 'known', name: 'output_tokens', value: '0' },
  ]);
  assert.deepEqual(await measurements({ input: 4 }), [input]);
});

test('an unknown cost is settled as unknown and ends the turn', async () => {
  const { outcome, settled } = await runStep({}, { state: 'absent' });
  assert.equal((await outcome).kind, 'unknown');
  assert.equal(
    (settled[0]!.evidence as { amountLexeme: unknown }).amountLexeme,
    null,
  );
});

test('different provider generation ids fail the step and retain unresolved custody', async () => {
  const { outcome, settled } = await runStep({}, KNOWN, undefined, undefined, {
    invokeNative: async (request, ctx) => {
      await ctx.onEffectId('gen-a');
      await ctx.onEffectId('gen-b');
      return { ...native(KNOWN) } as never;
    },
  });
  assert.deepEqual(await outcome, {
    kind: 'failed',
    code: 'provider-identity-conflict',
  });
  assert.equal(
    (settled[0]!.evidence as { amountLexeme: unknown }).amountLexeme,
    null,
  );
});

test('a lane refusal at T1 sends nothing and keeps the Usage reason', async () => {
  const { outcome, order } = await runStep({
    reserveStep: async () => ({
      status: 'committed',
      value: { kind: 'refused', reason: 'unresolved_effect' },
    }),
  });
  assert.deepEqual(await outcome, {
    kind: 'refused',
    code: 'unresolved_effect',
  });
  assert.ok(!order.includes('send') && !order.includes('authorizeStep'));
});

test('an unacknowledged T2 or settlement is thrown to recovery', async () => {
  const t2 = await runStep({
    authorizeStep: async () => ({ kind: 'commit_unknown' }),
  });
  await assert.rejects(t2.outcome, StepUnacknowledged);
  assert.ok(!t2.order.includes('send'));
  const b = await runStep({
    settleStep: async () => ({ status: 'commitUnknown' }),
  });
  await assert.rejects(b.outcome, StepUnacknowledged);
});

test('an erased result is settled and never returned', async () => {
  const { outcome } = await runStep({
    settleStep: async () => ({
      status: 'committed',
      value: {
        kind: 'settled',
        financialDisposition: 'compatible',
        status: 'failed',
        reason: 'content-erased',
      },
    }),
  });
  assert.deepEqual(await outcome, { kind: 'failed', code: 'content-erased' });
});

test('a held financial disposition ends the turn without returning the answer', async () => {
  const { outcome } = await runStep({
    settleStep: async () => ({
      status: 'committed',
      value: {
        kind: 'settled',
        financialDisposition: 'held',
        status: 'failed',
        reason: 'settled-held',
      },
    }),
  });
  assert.deepEqual(await outcome, { kind: 'failed', code: 'settled-held' });
});

test('an unresolved financial disposition ends the turn even when cost and effect id are known', async () => {
  const { outcome } = await runStep({
    settleStep: async () => ({
      status: 'committed',
      value: {
        kind: 'settled',
        financialDisposition: 'unresolved',
        status: 'unknown',
        reason: 'financial-settlement-unresolved',
      },
    }),
  });
  assert.deepEqual(await outcome, { kind: 'unknown', code: 'pending' });
});

test('capture and storage are asked under the attempt identity', async () => {
  const identities: unknown[] = [];
  const { outcome } = await runStep({
    captureBodies: async (_: unknown, identity: unknown, bodies: unknown[]) => {
      identities.push(identity);
      return bodies.map((_, i) => ({ digest: `d${i}`, erased: false }));
    },
    storeResult: async (_: unknown, identity: unknown) => {
      identities.push(identity);
      return { digest: 'r', erased: false };
    },
  });
  await outcome;
  const identity = {
    storyId: 's',
    attemptId: 'a',
    userId: 'u',
    executorRef: 'e',
  };
  assert.deepEqual(identities, [identity, identity]);
});

test('a denied input capture reserves and sends nothing', async () => {
  const { outcome, order } = await runStep({
    captureBodies: async () => {
      throw new AuthorityDenied();
    },
  });
  await assert.rejects(outcome, AuthorityDenied);
  assert.deepEqual(order, ['captureBodies']);
});

test('an answer that may not be stored is charged and never returned', async () => {
  // Settlement still answers `proposals` here: the step drops the answer by itself.
  const { outcome, settled } = await runStep({ storeResult: async () => null });
  assert.deepEqual(await outcome, { kind: 'failed', code: 'content-erased' });
  assert.deepEqual(settled[0]!.outcome, {
    status: 'failed',
    reason: 'content-erased',
  });
  assert.equal(
    (settled[0]!.evidence as { amountLexeme: unknown }).amountLexeme,
    '0.01',
  );
});

const RUN = { namespace: 'n', workflowId: 'w', runId: 'r' };
const OBSERVED = {
  scope: 'working:candidate',
  document_id: '00000000-0000-4000-8000-000000000001',
  revision: 0,
};
const OTHER = {
  ...OBSERVED,
  document_id: '00000000-0000-4000-8000-000000000002',
};

interface World {
  readonly erasurePendingAt?: string;
  readonly deadline?: string | null;
  readonly runtime?: Partial<
    ReturnType<NonNullable<StoryPlayActivityDeps['runtime']>>
  >;
  /** What the tool does; the default records one more read. */
  readonly tool?: (
    signal: AbortSignal,
    tracker: ReadObservationTracker,
  ) => void | Promise<void>;
}

/** The Activities over one stored attempt and a composed writer with a real tracker. */
function writerRig(world: World = {}) {
  const composed: unknown[] = [];
  const invoked: { signal: AbortSignal; seen: unknown }[] = [];
  const closes: unknown[] = [];
  const tracker = new ReadObservationTracker({
    resolve: async () => undefined,
  });
  const row = {
    story_id: 's',
    purpose: 'initialization',
    executor_ref: JSON.stringify(['n', 'w', 'r']),
    usage_operation_id: 'o',
    set_id: 'set',
    base_edition: 1,
    collection_id: 'c',
    erasure_pending_at: world.erasurePendingAt ?? null,
    deadline:
      world.deadline === undefined
        ? new Date(Date.now() + 3_600_000).toISOString()
        : world.deadline,
  };
  const activities = createActivities({
    db: {
      execute: async () => ({ rows: [row] }),
      select: () => ({
        from: () => ({ where: async () => [{ userId: 'u' }] }),
      }),
    },
    runtime: () => ({
      run: RUN,
      signal: new AbortController().signal,
      startToCloseTimeoutMs: 120_000,
      scheduledTimestampMs: Date.now(),
      scheduleToCloseTimeoutMs: 0,
      heartbeat: () => undefined,
      ...world.runtime,
    }),
    operations: {
      bindAttempt: async () => ({
        status: 'committed',
        value: { kind: 'bound', storyId: 's' },
      }),
      closeAttempt: async (_: unknown, input: unknown) => {
        closes.push(input);
        return { status: 'committed', value: { kind: 'sealed' } };
      },
      composeWriterMission: async () => {
        composed.push(1);
        return {
          tracker,
          bindings: {
            invoke: async (
              _name: string,
              _input: unknown,
              { signal }: { signal: AbortSignal },
            ) => {
              invoked.push({ signal, seen: tracker.observations() });
              if (world.tool) {
                await world.tool(signal, tracker);
              } else {
                tracker.record(OTHER);
              }
              return { outcome: { kind: 'ok', output: 'done' } };
            },
          },
        };
      },
    },
  } as unknown as StoryPlayActivityDeps);
  return { activities, composed, invoked, closes };
}

const toolInput = (observations: unknown = []) =>
  ({
    storyId: 's',
    attemptId: 'a',
    call: { toolName: 'read_file', input: {}, effectKey: 'a:e0' },
    observations,
  }) as never;

test('a tool call starts from exactly what it was handed and returns what it read', async () => {
  const rig = writerRig();
  for (const activity of ['invokeTool', 'seal'] as const) {
    assert.deepEqual(await rig.activities[activity](toolInput([OBSERVED])), {
      outcome: { kind: 'ok', output: 'done' },
      observations: [OBSERVED, OTHER],
    });
  }
  // The cached writer kept nothing of the earlier calls.
  await rig.activities.invokeTool(toolInput());
  assert.deepEqual(
    rig.invoked.map((call) => call.seen),
    [[OBSERVED], [OBSERVED], []],
  );
  assert.equal(rig.composed.length, 1);
});

test('a missing or malformed read state invokes no tool', async () => {
  const rig = writerRig();
  for (const observations of [
    null,
    [{ ...OBSERVED, scope: 'adoption:x' }],
    [OBSERVED, OBSERVED],
  ]) {
    await assert.rejects(rig.activities.invokeTool(toolInput(observations)), {
      type: 'story_play_activity_failed',
    });
  }
  assert.equal(rig.invoked.length, 0);
});

test('a marked attempt or an unreadable deadline starts no new writer work', async () => {
  for (const world of [
    { erasurePendingAt: '2026-01-01' },
    { deadline: null },
    { deadline: 'soon' },
  ]) {
    const rig = writerRig(world);
    const denied = { type: 'story_play_authority_denied' };
    await assert.rejects(rig.activities.invokeTool(toolInput()), denied);
    await assert.rejects(rig.activities.seal(toolInput()), denied);
    await assert.rejects(
      rig.activities.generateStep({ attemptId: 'a' } as never),
      denied,
    );
    assert.equal(rig.composed.length + rig.invoked.length, 0);
    // Closing is not new work.
    await rig.activities.closeFinance({
      attemptId: 'a',
      outcome: { failureCode: 'x' },
    });
    assert.equal(rig.closes.length, 1);
  }
  const marked = writerRig({ erasurePendingAt: '2026-01-01' });
  assert.deepEqual(await marked.activities.bind({ attemptId: 'a' }), {
    kind: 'refused',
    reason: 'content-erased',
  });
  assert.equal(marked.composed.length, 0);
});

test('a seal is aborted at the earliest of its limits or on cancellation', async () => {
  const abortedAtStart = async (world: World) => {
    const rig = writerRig(world);
    await rig.activities.seal(toolInput());
    return rig.invoked[0]!.signal.aborted;
  };
  const past = new Date(Date.now() - 1_000).toISOString();
  assert.equal(await abortedAtStart({}), false);
  assert.equal(await abortedAtStart({ deadline: past }), true);
  assert.equal(
    await abortedAtStart({ runtime: { startToCloseTimeoutMs: 30_000 } }),
    true,
  );
  assert.equal(
    await abortedAtStart({
      runtime: {
        scheduledTimestampMs: Date.now() - 10_000,
        scheduleToCloseTimeoutMs: 5_000,
      },
    }),
    true,
  );

  const cancel = new AbortController();
  const seen: boolean[] = [];
  const rig = writerRig({
    runtime: { signal: cancel.signal },
    tool: (signal) => {
      seen.push(signal.aborted);
      cancel.abort(new CancelledFailure('cancelled'));
      seen.push(signal.aborted);
    },
  });
  await rig.activities.seal(toolInput());
  assert.deepEqual(seen, [false, true]);

  // The cutoff also fires while the tool is running.
  const slow = writerRig({
    deadline: new Date(Date.now() + 50).toISOString(),
    tool: (signal) =>
      new Promise<void>((resolve) => {
        const guard = setTimeout(resolve, 5_000);
        signal.addEventListener('abort', () => {
          clearTimeout(guard);
          resolve();
        });
      }),
  });
  await slow.activities.seal(toolInput());
  assert.equal(slow.invoked[0]!.signal.aborted, true);
});

test('not-invoked rows need the same executor on a live attempt', async () => {
  const run = async (status: string, executor: string) => {
    const statements: string[] = [];
    const tx = {
      execute: async (query: SQL) => {
        statements.push(new PgDialect().sqlToQuery(query).sql);
        return { rows: [{ status, executor_ref: 'e' }] };
      },
    } as unknown as Tx;
    const db = {
      transaction: (body: (t: Tx) => Promise<unknown>) => body(tx),
    } as unknown as Db;
    await recordNotInvoked(db, {
      attemptId: 'a',
      executorRef: executor,
      effects: [
        {
          effectKey: 'a:e0',
          toolName: 't',
          toolVersion: '1',
          inputDigest: 'x',
          effectiveInputDigest: 'x',
        },
      ],
    });
    return statements;
  };
  for (const status of ['running', 'sealed']) {
    assert.match((await run(status, 'e'))[1]!, /do nothing/);
  }
  await assert.rejects(run('held', 'e'), AuthorityDenied);
  await assert.rejects(run('running', 'other'), AuthorityDenied);
});

test('abandon closes only this Run or an unbound attempt, and failures are sanitized', async () => {
  const closes: string[] = [];
  const abandon = async (bound: string | null) => {
    const activities = createActivities({
      db: {
        execute: async () => ({
          rows: [{ story_id: 's', executor_ref: bound }],
        }),
      },
      runtime: () => ({
        run: { namespace: 'n', workflowId: 'w', runId: 'r' },
        signal: new AbortController().signal,
        heartbeat: () => undefined,
      }),
      operations: {
        closeAttempt: async () => {
          closes.push('bound');
          return { status: 'committed', value: { kind: 'sealed' } };
        },
        closeUnboundAttempt: async () => {
          closes.push('unbound');
          return { status: 'commitUnknown' };
        },
      },
    } as unknown as StoryPlayActivityDeps);
    await activities.abandon({ attemptId: 'a', failureCode: 'x' });
  };
  await abandon('["n","w","r"]');
  await abandon('["n","w","other"]');
  await assert.rejects(abandon(null), { type: 'story_play_activity_failed' });
  assert.deepEqual(closes, ['bound', 'unbound']);
});

const ACTIVITY_NAMES = [
  'bind',
  'abandon',
  'generateStep',
  'invokeTool',
  'seal',
  'recoverStep',
  'releaseStep',
  'recordNotInvoked',
  'closeFinance',
  'publish',
  'admitOpening',
  'reconcile',
];

/** `recoverStep` as the plainest Activity: it returns or throws what its operation does. */
function recovering(
  operation: () => Promise<unknown>,
  reportActivity?: StoryPlayActivityDeps['reportActivity'],
) {
  const activities = createActivities({
    db: {},
    reportActivity,
    runtime: () => ({ run: RUN }),
    operations: { recoverStep: operation },
  } as unknown as StoryPlayActivityDeps);
  return activities.recoverStep({
    storyId: 'secret-story',
    attemptId: 'secret-attempt',
    stepId: 'secret-step',
  });
}

/** The reports without their durations, which are checked here. */
function withoutDurations(reports: readonly ActivityReport[]) {
  return reports.map((report) => {
    if (report.event === 'started') {
      return report;
    }
    const { durationMs, ...rest } = report;
    assert.ok(Number.isInteger(durationMs) && durationMs >= 0);
    return rest;
  });
}

test('a returned result is unchanged and reported as completed, refusal or not', async () => {
  const reports: ActivityReport[] = [];
  const result = { kind: 'refused', reason: 'secret-result' };
  assert.equal(
    await recovering(
      async () => result,
      (report) => reports.push(report),
    ),
    result,
  );
  assert.deepEqual(withoutDurations(reports), [
    { activity: 'recoverStep', event: 'started' },
    { activity: 'recoverStep', event: 'completed' },
  ]);
  assert.doesNotMatch(JSON.stringify(reports), /secret-/);
});

test('a thrown failure is reported by its fixed code and thrown as without reporting', async () => {
  const cancelled = new CancelledFailure('secret-cancel');
  const cases = [
    [new AuthorityDenied(), 'failed', 'story_play_authority_denied'],
    [new Error('secret-error'), 'failed', 'story_play_activity_failed'],
    [cancelled, 'cancelled', undefined],
  ] as const;
  for (const [error, event, failureCode] of cases) {
    const fail = async () => {
      throw error;
    };
    const reports: ActivityReport[] = [];
    const thrownBy = (run: Promise<unknown>) =>
      run.then(
        () => assert.fail('resolved'),
        (thrown: unknown) => thrown,
      );
    for (const thrown of [
      await thrownBy(recovering(fail)),
      await thrownBy(recovering(fail, (report) => reports.push(report))),
    ]) {
      if (event === 'cancelled') {
        assert.equal(thrown, cancelled);
      } else {
        assert.ok(thrown instanceof ApplicationFailure);
        assert.equal(thrown.type, failureCode);
        assert.equal(thrown.message, failureCode);
        assert.equal(thrown.nonRetryable, false);
      }
    }
    assert.deepEqual(withoutDurations(reports), [
      { activity: 'recoverStep', event: 'started' },
      { activity: 'recoverStep', event, ...(failureCode && { failureCode }) },
    ]);
    assert.doesNotMatch(JSON.stringify(reports), /secret-/);
  }
});

test('a reporting callback that throws changes neither result nor failure', async () => {
  let calls = 0;
  const broken = () => {
    calls += 1;
    throw new Error('reporter');
  };
  assert.equal(await recovering(async () => 'done', broken), 'done');
  await assert.rejects(
    recovering(async () => {
      throw new AuthorityDenied();
    }, broken),
    { type: 'story_play_authority_denied' },
  );
  assert.equal(calls, 4);
});

test('every Activity reports under its own name', async () => {
  const reports: ActivityReport[] = [];
  const fail = async () => {
    throw new Error('secret-error');
  };
  const activities = createActivities({
    db: {},
    reportActivity: (report: ActivityReport) => reports.push(report),
    runtime: () => {
      throw new Error('secret-runtime');
    },
    operations: { financeTransaction: fail, reconcile: fail },
  } as unknown as StoryPlayActivityDeps);
  assert.deepEqual(Object.keys(activities), ACTIVITY_NAMES);
  for (const run of Object.values(activities)) {
    await assert.rejects(
      (run as (input: object) => Promise<unknown>)({
        attemptId: 'secret-attempt',
      }),
    );
  }
  assert.deepEqual(
    withoutDurations(reports),
    ACTIVITY_NAMES.flatMap((activity) => [
      { activity, event: 'started' },
      { activity, event: 'failed', failureCode: 'story_play_activity_failed' },
    ]),
  );
});

/** What `requireOwned` reads: a funded attempt bound to `RUN`. */
const ownedDb = (row: object) => ({
  execute: async () => ({
    rows: [
      {
        story_id: 'secret-story',
        executor_ref: '["n","w","r"]',
        usage_operation_id: 'op',
        erasure_pending_at: null,
        deadline: '2030-01-01T00:00:00Z',
        ...row,
      },
    ],
  }),
  select: () => ({
    from: () => ({ where: async () => [{ userId: 'secret-user' }] }),
  }),
});

/** One Activity whose operation returns `result`; what it returned and what it reported. */
async function completing(
  activity: 'bind' | 'closeFinance' | 'publish' | 'admitOpening' | 'reconcile',
  result: object,
  reportActivity?: StoryPlayActivityDeps['reportActivity'],
) {
  const reports: ActivityReport[] = [];
  const committed = async () => ({ status: 'committed', value: result });
  const activities = createActivities({
    // No working set ends `bind` before it composes a writer.
    db: ownedDb({ set_id: null }),
    log: () => assert.fail('nothing to log'),
    runtime: () => ({ run: RUN }),
    reportActivity:
      reportActivity ?? ((report: ActivityReport) => reports.push(report)),
    operations: {
      bindAttempt: committed,
      closeAttempt: committed,
      publishAttempt: async () => result,
      financeTransaction: committed,
      startAttempt: async () => 'started',
      reconcile: async () => result,
    },
  } as unknown as StoryPlayActivityDeps);
  const returned = await (
    activities[activity] as (input: object) => Promise<unknown>
  )({
    attemptId: 'secret-attempt',
    outcome: { failureCode: 'secret-input' },
    initializationAdmissionId: 'secret-admission',
  });
  const [, completed] = withoutDurations(reports);
  return { returned, completed };
}

const SECRETS = {
  storyId: 'secret-story',
  attemptId: 'secret-attempt',
  admissionId: 'secret-admission',
  publicationId: 'secret-publication',
  failureCode: 'secret-code',
  row: 'secret-row',
};

test('a completed Activity reports its own outcome and nothing else from the result', async () => {
  const cases = [
    ['bind', { kind: 'refused', reason: 'secret-reason' }, 'refused'],
    ['closeFinance', { kind: 'sealed' }, 'sealed'],
    ['closeFinance', { kind: 'published' }, 'published'],
    ['closeFinance', { kind: 'failed_known' }, 'failed_known'],
    ['publish', { kind: 'published', sequence: 1 }, 'published'],
    ['publish', { kind: 'blocked', reason: 'secret-block' }, 'blocked'],
    ['publish', { kind: 'refused', code: 'secret-refusal' }, 'refused'],
    ['admitOpening', { status: 'admitted' }, 'admitted'],
    ['admitOpening', { status: 'exists' }, 'exists'],
    ['admitOpening', { status: 'blocked', block: 'secret-block' }, 'blocked'],
    ['admitOpening', { status: 'not_due', reason: 'secret-why' }, 'not_due'],
    ['admitOpening', { status: 'refused', code: 'secret-code' }, 'refused'],
  ] as const;
  for (const [activity, shape, outcome] of cases) {
    const result = { ...SECRETS, ...shape };
    const { returned, completed } = await completing(activity, result);
    assert.equal(returned, result);
    assert.deepEqual(completed, { activity, event: 'completed', outcome });
  }
});

test('a held close reports its exact reason', async () => {
  for (const reason of [
    'unsettled_attempt',
    'open_incident',
    'finance_not_cleared',
    'unresolved_tool_effect',
  ]) {
    const result = { ...SECRETS, kind: 'held', reason };
    const { returned, completed } = await completing('closeFinance', result);
    assert.equal(returned, result);
    assert.deepEqual(completed, {
      activity: 'closeFinance',
      event: 'completed',
      outcome: 'held',
      reason,
    });
  }
});

test('a bound mission reports only that it was bound', async () => {
  const reports: ActivityReport[] = [];
  const activities = createActivities({
    db: ownedDb({ set_id: 'set', base_edition: 1, collection_id: 'c' }),
    runtime: () => ({ run: RUN }),
    reportActivity: (report: ActivityReport) => reports.push(report),
    operations: {
      bindAttempt: async () => ({
        status: 'committed',
        value: { kind: 'bound', deadline: '2030-01-01T00:00:00Z' },
      }),
      composeWriterMission: async () => ({ mission: 'secret-prompt' }),
    },
  } as unknown as StoryPlayActivityDeps);
  const bound = await activities.bind({ attemptId: 'secret-attempt' });
  assert.equal(bound.kind, 'bound');
  assert.deepEqual(withoutDurations(reports)[1], {
    activity: 'bind',
    event: 'completed',
    outcome: 'bound',
  });
  assert.doesNotMatch(JSON.stringify(reports), /secret-/);
});

test('reconcile reports the seven counts of its pass and returns nothing', async () => {
  const counts = {
    started: 1,
    openingsAdmitted: 2,
    holdsResolved: 3,
    attemptsClosed: 4,
    sealsPublished: 5,
    executionsDeleted: 6,
    failed: 7,
  };
  const { returned, completed } = await completing('reconcile', {
    ...SECRETS,
    ...counts,
  });
  assert.equal(returned, undefined);
  assert.deepEqual(completed, {
    activity: 'reconcile',
    event: 'completed',
    ...counts,
  });
});

test('a result that cannot be read, or a failing reporter, changes nothing', async () => {
  // The Activity reads only `kind`; `reason` is read by the diagnostic alone.
  const unreadable = {
    kind: 'held',
    get reason(): string {
      throw new Error('secret-getter');
    },
  };
  const { returned, completed } = await completing('closeFinance', unreadable);
  assert.equal(returned, unreadable);
  assert.deepEqual(completed, { activity: 'closeFinance', event: 'completed' });

  const broken = () => {
    throw new Error('reporter');
  };
  const held = { kind: 'held', reason: 'open_incident' };
  assert.equal((await completing('closeFinance', held, broken)).returned, held);
  assert.equal(
    (await completing('reconcile', { failed: 1 }, broken)).returned,
    undefined,
  );
});
