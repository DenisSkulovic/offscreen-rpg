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
import {
  activityTraceFrom,
  stepNumberFromId,
  type TraceRecord,
} from '../../src/activities/trace.js';
import type {
  ActivityReport,
  ActivityTrace,
  GenerateStepActivityInput,
  StoryPlayActivities,
} from '../../src/activities/types.js';
import {
  createStepFacts,
  tokenCount,
  type StepFacts,
} from '../../src/writing/steps/step-facts.js';
import { recordNotInvoked } from '../../src/writing/tool-effects/not-invoked.js';
import { installPreviewPublisher } from '../../src/inspection/live/preview.js';
import type { PreviewPublisher } from '../../src/writing/preview.js';
import { ReadObservationTracker } from '../../src/writing/tools/read-observations.js';
import type { ExecutionDefinition } from '@offscreen/agents/turn';
import { writerToolDefinition } from '../../src/writing/admission-tools.js';
import { admissionCompositionDigest } from '../../src/writing/composition-digest.js';
import {
  LIVE_OPENROUTER_CHAT_ENDPOINT,
  writerAdmissionPolicy,
} from '../../src/writing/route-policy.js';
import { operationRow, usageSelects } from '../fixtures/usage-rows.js';
import { headRow } from '../fixtures/rows.js';

const stubDb = {} as unknown as Db;
type SettledWrite = Record<string, unknown>;
const settledWrite = (settled: SettledWrite[]) =>
  headRow(settled, 'expected one settled step');
const settledEvidence = (settled: SettledWrite[]) =>
  settledWrite(settled).evidence as {
    measurements?: unknown;
    amountLexeme?: unknown;
    outcome?: unknown;
    providerEffectId?: unknown;
  };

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

const ACTIVITY_POLICY = writerAdmissionPolicy({
  transport: 'scripted',
  routeId: 'route-a',
  routeVersion: 'v1',
  providerId: 'provider-a',
  modelId: 'test/model',
  issuer: 'synthetic-issuer',
  billingNamespace: 'synthetic-billing',
  endpoint: 'https://synthetic.invalid/v1/chat/completions',
  priceVersion: 'p1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '100',
    outputMicrousdPerMillionTokens: '400',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
  capMicrousd: { initialization: '10', opening: '20', continuation: '30' },
});

/** Usage's view of the attempt's operation: scripted, opened by `actorId`. */
const usageReads = (actorId: string) =>
  usageSelects({ usage_operation: [operationRow({ actorId })] });

/** Custody fakes that record their order; the Models lane between them is real. */
function runStep(
  custody: Partial<Record<keyof StepCustody, unknown>> = {},
  cost: object = KNOWN,
  tokens?: object,
  preview?: PreviewPublisher,
  invoker?: Partial<GenerateStepContext['invoker']>,
  facts: StepFacts = createStepFacts(),
  signal: AbortSignal = new AbortController().signal,
) {
  const sent: unknown[] = [];
  const order: string[] = [];
  const settled: Record<string, unknown>[] = [];
  const committed = (value: unknown) => ({ status: 'committed', value });
  const fakes: Record<string, unknown> = {
    purposePolicyForStep: () =>
      Promise.resolve({
        maxOutputTokensPerStep: 65536,
        modelId: 'test/model',
        transport: 'scripted',
      }),
    captureBodies: (_db: unknown, _identity: unknown, bodies: unknown[]) =>
      Promise.resolve(
        bodies.map((_, i) => ({ digest: `d${String(i)}`, erased: false })),
      ),
    prepareStableWire: (_db: unknown, _invoker: unknown, request: unknown) => {
      sent.push(request);
      return Promise.resolve({
        kind: 'stable',
        wire: { sha256: 'w', size: 1, bytes: new Uint8Array(1) },
      });
    },
    reserveStep: (_db: unknown, _deps: unknown, input: unknown) => {
      sent.push(input);
      return Promise.resolve(
        committed({ kind: 'reserved', binding: {}, usageAttemptId: 'u' }),
      );
    },
    authorizeStep: () => Promise.resolve({ kind: 'authorized', permit: {} }),
    releaseUnsentStep: () => Promise.resolve(committed({ kind: 'released' })),
    storeResult: () => Promise.resolve({ digest: 'r', erased: false }),
    settleStep: (_db: unknown, input: Record<string, unknown>) => {
      settled.push(input);
      return Promise.resolve(
        committed({
          kind: 'settled',
          financialDisposition: 'compatible',
          status: 'proposals',
          reason: null,
        }),
      );
    },
    recordEffectId: () => Promise.resolve(committed({})),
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
      db: stubDb,
      policy: {} as never,
      custody: traced,
      preview,
      invoker: {
        prepareWire: () => Promise.reject(new Error('faked by custody')),
        invoke: () =>
          Promise.reject(new Error('Story Play does not call invoke yet')),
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
      signal,
      tools: {
        toolsFor: () => ({
          write_file: { inputSchema: z.strictObject({ a: z.number() }) },
        }),
      },
      request: {
        stepId: 'a:s1',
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
    facts,
  );
  return { outcome, order, settled, sent, facts };
}

test('a step captures, reserves, authorizes, sends once and settles in order', async () => {
  const { outcome, order, settled } = runStep();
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
  assert.deepEqual(settledEvidence(settled), {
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
    publish: (channel: string) => Promise.resolve(void published.push(channel)),
  };
  const db = stubDb;
  for (const deploymentLabel of ['production', 'staging', undefined]) {
    const preview = installPreviewPublisher(
      db,
      { OFFSCREEN_DEPLOYMENT: deploymentLabel } as never,
      redis,
    );
    assert.equal(preview, undefined);
    await runStep({}, KNOWN, undefined, preview).outcome;
  }
  const development = {
    OFFSCREEN_DEPLOYMENT: 'development-poc' as const,
    DEV_INSPECTORS: [],
  };
  assert.equal(installPreviewPublisher(db, development, undefined), undefined);
  // No designated inspector: installed, and still silent.
  await runStep(
    {},
    KNOWN,
    undefined,
    installPreviewPublisher(db, development, redis),
  ).outcome;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(published, []);
});

test('a step offers its deltas to the installed preview under its own identity', async () => {
  const seen: unknown[] = [];
  const { outcome } = runStep({}, KNOWN, undefined, {
    forStep: (target) => (text) => {
      seen.push({ ...target, text });
      return Promise.resolve(true);
    },
  });
  assert.equal((await outcome).kind, 'proposals');
  assert.deepEqual(seen, [
    { storyId: 's', attemptId: 'a', stepId: 'a:s1', text: 'delta' },
  ]);
});

test(
  'a pending preview publisher does not block generation or settlement',
  { timeout: 5000 },
  async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let releasePublish: ((value: boolean) => void) | undefined;
    const publishGate = new Promise<boolean>((resolve) => {
      releasePublish = resolve;
    });
    let publisherInvoked = false;
    const preview: PreviewPublisher = {
      forStep: () => () => {
        publisherInvoked = true;
        return publishGate;
      },
    };
    try {
      const { outcome, settled } = runStep({}, KNOWN, undefined, preview);
      assert.equal((await outcome).kind, 'proposals');
      assert.equal(publisherInvoked, true);
      assert.deepEqual(settledEvidence(settled), {
        providerEffectId: 'gen-1',
        amountLexeme: '0.01',
        measurements: [],
      });
    } finally {
      releasePublish?.(true);
      t.mock.timers.reset();
    }
  },
);

test('a rejecting preview publisher does not change generation or settlement', async () => {
  let publisherInvoked = false;
  const preview: PreviewPublisher = {
    forStep: () => () => {
      publisherInvoked = true;
      return Promise.reject(new Error('preview broker failed'));
    },
  };
  const { outcome, settled } = runStep({}, KNOWN, undefined, preview);
  assert.equal((await outcome).kind, 'proposals');
  assert.equal(publisherInvoked, true);
  assert.deepEqual(settledEvidence(settled), {
    providerEffectId: 'gen-1',
    amountLexeme: '0.01',
    measurements: [],
  });
});

test('the quoted output cap is on the checked wire and on the send', async () => {
  const { outcome, sent } = runStep();
  await outcome;
  assert.deepEqual(
    sent.map((s) => (s as { maxOutputTokens: number }).maxOutputTokens),
    [10, 10, 10],
  );
});

test('a lower route output ceiling applies on the wire, quote and send', async () => {
  const { outcome, sent } = runStep({
    purposePolicyForStep: () =>
      Promise.resolve({
        maxOutputTokensPerStep: 3,
        modelId: 'test/model',
        transport: 'scripted',
      }),
  });
  await outcome;
  assert.deepEqual(
    sent.map((s) => (s as { maxOutputTokens: number }).maxOutputTokens),
    [3, 3, 3],
  );
});

test('the remaining turn output budget still wins when it is lower', async () => {
  const { outcome, sent } = runStep({
    purposePolicyForStep: () =>
      Promise.resolve({
        maxOutputTokensPerStep: 100,
        modelId: 'test/model',
        transport: 'scripted',
      }),
  });
  await outcome;
  assert.deepEqual(
    sent.map((s) => (s as { maxOutputTokens: number }).maxOutputTokens),
    [10, 10, 10],
  );
});

test('reported token counts reach settlement; an unreported one stays absent', async () => {
  const measurements = async (tokens: object) => {
    const { outcome, settled } = runStep({}, KNOWN, tokens);
    await outcome;
    return settledEvidence(settled).measurements;
  };
  const input = { state: 'known', name: 'input_tokens', value: '4' };
  assert.deepEqual(await measurements({ input: 4, output: 0 }), [
    input,
    { state: 'known', name: 'output_tokens', value: '0' },
  ]);
  assert.deepEqual(await measurements({ input: 4 }), [input]);
});

test('an unknown cost is settled as unknown and ends the turn', async () => {
  const { outcome, settled } = runStep({}, { state: 'absent' });
  assert.equal((await outcome).kind, 'unknown');
  assert.equal(settledEvidence(settled).amountLexeme, null);
});

test('different provider generation ids fail the step and retain unresolved custody', async () => {
  const { outcome, settled } = runStep({}, KNOWN, undefined, undefined, {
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
  assert.equal(settledEvidence(settled).amountLexeme, null);
});

test('a lane refusal at T1 sends nothing and keeps the Usage reason', async () => {
  const { outcome, order } = runStep({
    reserveStep: () =>
      Promise.resolve({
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
  const t2 = runStep({
    authorizeStep: () => Promise.resolve({ kind: 'commit_unknown' }),
  });
  await assert.rejects(t2.outcome, StepUnacknowledged);
  assert.ok(!t2.order.includes('send'));
  const b = runStep({
    settleStep: () => Promise.resolve({ status: 'commitUnknown' }),
  });
  await assert.rejects(b.outcome, StepUnacknowledged);
});

test('an erased result is settled and never returned', async () => {
  const { outcome } = runStep({
    settleStep: () =>
      Promise.resolve({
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
  const { outcome } = runStep({
    settleStep: () =>
      Promise.resolve({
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
  const { outcome } = runStep({
    settleStep: () =>
      Promise.resolve({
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

for (const [name, patch, stop] of [
  ['unconfirmed cleanup', { cleanup: 'unconfirmed' }, 'cleanup-unconfirmed'],
  [
    'an unobserved quantity',
    { quantity: { state: 'absent' } },
    'quantity-invalid',
  ],
] as const) {
  test(`${name}: the native result is charged but never stored or returned as an answer`, async () => {
    const { outcome, order, settled } = runStep(
      {},
      KNOWN,
      undefined,
      undefined,
      {
        invokeNative: async (_request, ctx) => {
          assert.equal(ctx.consume(new Uint8Array(1)), true);
          await ctx.onEffectId('gen-1');
          return { ...native(KNOWN), ...patch } as never;
        },
      },
    );
    assert.deepEqual(await outcome, { kind: 'unknown', code: stop });
    assert.ok(!order.includes('storeResult'), 'nothing recoverable is stored');
    assert.deepEqual(settledWrite(settled).outcome, {
      status: 'failed',
      reason: stop,
    });
    assert.equal(
      settledEvidence(settled).amountLexeme,
      '0.01',
      'the known charge is still settled',
    );
  });
}

test('capture and storage are asked under the attempt identity', async () => {
  const identities: unknown[] = [];
  const { outcome } = runStep({
    captureBodies: (_: unknown, identity: unknown, bodies: unknown[]) => {
      identities.push(identity);
      return Promise.resolve(
        bodies.map((_, i) => ({ digest: `d${String(i)}`, erased: false })),
      );
    },
    storeResult: (_: unknown, identity: unknown) => {
      identities.push(identity);
      return Promise.resolve({ digest: 'r', erased: false });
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
  const { outcome, order } = runStep({
    captureBodies: () => {
      return Promise.reject(new AuthorityDenied());
    },
  });
  await assert.rejects(outcome, AuthorityDenied);
  assert.deepEqual(order, ['captureBodies']);
});

test('an answer that may not be stored is charged and never returned', async () => {
  // Settlement still answers `proposals` here: the step drops the answer by itself.
  const { outcome, settled } = runStep({
    storeResult: () => Promise.resolve(null),
  });
  assert.deepEqual(await outcome, { kind: 'failed', code: 'content-erased' });
  assert.deepEqual(settledWrite(settled).outcome, {
    status: 'failed',
    reason: 'content-erased',
  });
  assert.equal(settledEvidence(settled).amountLexeme, '0.01');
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
  /** The stored admission digest; the default is a current admission of the actual tools. */
  digest?: () => Promise<string | null>;
  /** Changes the tool definition the composed writer actually has. */
  readonly alter?: (definition: ExecutionDefinition) => ExecutionDefinition;
  /** What the tool does; the default records one more read. */
  readonly tool?: (
    signal: AbortSignal,
    tracker: ReadObservationTracker,
  ) => void | Promise<void>;
}

type Capture = Parameters<typeof admissionCompositionDigest>[2];
const CAPTURE = {
  profile: { revisionId: 'profile-1', skillVersionIds: [] },
} as unknown as Capture;

/** The Activities over one stored attempt and a composed writer with a real tracker. */
function writerRig(world: World = {}) {
  const digest =
    world.digest ??
    (() =>
      admissionCompositionDigest(ACTIVITY_POLICY, 'initialization', CAPTURE));
  const composed: unknown[] = [];
  const invoked: { signal: AbortSignal; seen: unknown }[] = [];
  const dispatched: unknown[] = [];
  const closes: unknown[] = [];
  const tracker = new ReadObservationTracker({
    resolve: () => Promise.resolve(undefined),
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
      execute: async () => ({
        rows: [
          {
            ...row,
            composition_digest: await digest(),
            configuration_revision: 1,
          },
        ],
      }),
      ...usageReads('u'),
    },
    authority: { scripted: ACTIVITY_POLICY },
    invokers: {
      scripted: {
        invokeNative: (request: unknown) => {
          dispatched.push(request);
          return Promise.resolve({ kind: 'ok' });
        },
      } as never,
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
      bindAttempt: () =>
        Promise.resolve({
          status: 'committed',
          value: { kind: 'bound', storyId: 's' },
        }),
      closeAttempt: (_: unknown, input: unknown) => {
        closes.push(input);
        return Promise.resolve({
          status: 'committed',
          value: { kind: 'sealed' },
        });
      },
      readCapture: () => Promise.resolve(CAPTURE),
      composeWriterMission: async () => {
        composed.push(1);
        const actual = await writerToolDefinition('initialization', false);
        return {
          tracker,
          definition: world.alter ? world.alter(actual) : actual,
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
  return { activities, composed, invoked, dispatched, closes };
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
    return headRow(rig.invoked, 'expected seal invocation').signal.aborted;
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
  assert.equal(
    headRow(slow.invoked, 'expected seal invocation').signal.aborted,
    true,
  );
});

test('not-invoked rows need the same executor on a live attempt', async () => {
  const run = async (status: string, executor: string) => {
    const statements: string[] = [];
    const tx = {
      execute: (query: SQL) => {
        statements.push(new PgDialect().sqlToQuery(query).sql);
        return Promise.resolve({ rows: [{ status, executor_ref: 'e' }] });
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
    assert.match(
      headRow((await run(status, 'e')).slice(1), 'expected not-invoked row'),
      /do nothing/,
    );
  }
  await assert.rejects(run('held', 'e'), AuthorityDenied);
  await assert.rejects(run('running', 'other'), AuthorityDenied);
});

test('abandon closes only this Run or an unbound attempt, and failures are sanitized', async () => {
  const closes: string[] = [];
  const abandon = async (bound: string | null) => {
    const activities = createActivities({
      db: {
        execute: () =>
          Promise.resolve({
            rows: [{ story_id: 's', executor_ref: bound }],
          }),
      },
      runtime: () => ({
        run: { namespace: 'n', workflowId: 'w', runId: 'r' },
        signal: new AbortController().signal,
        heartbeat: () => undefined,
      }),
      operations: {
        closeAttempt: () => {
          closes.push('bound');
          return Promise.resolve({
            status: 'committed',
            value: { kind: 'sealed' },
          });
        },
        closeUnboundAttempt: () => {
          closes.push('unbound');
          return Promise.resolve({ status: 'commitUnknown' });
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
      () => Promise.resolve(result),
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
    const fail = () => {
      return Promise.reject(error);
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
  assert.equal(await recovering(() => Promise.resolve('done'), broken), 'done');
  await assert.rejects(
    recovering(() => {
      return Promise.reject(new AuthorityDenied());
    }, broken),
    { type: 'story_play_authority_denied' },
  );
  assert.equal(calls, 4);
});

test('every Activity reports under its own name', async () => {
  const reports: ActivityReport[] = [];
  const fail = () => {
    return Promise.reject(new Error('secret-error'));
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
/** A current admission of the actual initialization writer. */
const INITIAL_DIGEST = admissionCompositionDigest(
  ACTIVITY_POLICY,
  'initialization',
  CAPTURE,
);

const ownedDb = (row: object) => ({
  execute: async () => ({
    rows: [
      {
        story_id: 'secret-story',
        purpose: 'initialization',
        composition_digest: await INITIAL_DIGEST,
        configuration_revision: 1,
        executor_ref: '["n","w","r"]',
        usage_operation_id: 'op',
        erasure_pending_at: null,
        deadline: '2030-01-01T00:00:00Z',
        ...row,
      },
    ],
  }),
  ...usageReads('secret-user'),
});

/** One Activity whose operation returns `result`; what it returned and what it reported. */
async function completing(
  activity: 'bind' | 'closeFinance' | 'publish' | 'admitOpening' | 'reconcile',
  result: object,
  reportActivity?: StoryPlayActivityDeps['reportActivity'],
) {
  const reports: ActivityReport[] = [];
  const committed = () =>
    Promise.resolve({ status: 'committed', value: result });
  const activities = createActivities({
    // No working set ends `bind` before it composes a writer.
    db: ownedDb({ set_id: null }),
    authority: {
      scripted: {
        policy: ACTIVITY_POLICY,
        funding: undefined,
      },
    },
    invokers: {
      scripted: {
        invokeNative: () => Promise.resolve({ kind: 'ok' }),
      } as never,
    },
    log: () => assert.fail('nothing to log'),
    runtime: () => ({ run: RUN }),
    reportActivity:
      reportActivity ?? ((report: ActivityReport) => reports.push(report)),
    operations: {
      bindAttempt: committed,
      closeAttempt: committed,
      publishAttempt: () => Promise.resolve(result),
      financeTransaction: committed,
      startAttempt: () => Promise.resolve('started'),
      reconcile: () => Promise.resolve(result),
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
    ['publish', { kind: 'blocked', reasons: ['secret-block'] }, 'blocked'],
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
    authority: { scripted: ACTIVITY_POLICY },
    invokers: {
      scripted: {
        invokeNative: () => Promise.resolve({ kind: 'ok' }),
      } as never,
    },
    runtime: () => ({ run: RUN }),
    reportActivity: (report: ActivityReport) => reports.push(report),
    operations: {
      readCapture: () => Promise.resolve(CAPTURE),
      bindAttempt: () =>
        Promise.resolve({
          status: 'committed',
          value: { kind: 'bound', deadline: '2030-01-01T00:00:00Z' },
        }),
      composeWriterMission: async () => ({
        mission: 'secret-prompt',
        definition: await writerToolDefinition('initialization', false),
      }),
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

const TIMES = { startedAtMs: 1_000, endedAtMs: 1_100 };

/** Absent fields are left `undefined`, which the span writer omits. */
const present = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value)) as unknown;

test('step numbers come from step ids, not effect keys', () => {
  assert.equal(stepNumberFromId('turn:s3'), 3);
  assert.equal(stepNumberFromId('a:e0'), undefined);
});

test('each Activity maps to the metadata span contract', () => {
  const cases: {
    readonly activity: keyof StoryPlayActivities;
    readonly input: object;
    readonly result: object;
    readonly expected: ActivityTrace;
  }[] = [
    {
      activity: 'abandon',
      input: { attemptId: 'a1', failureCode: 'x' },
      result: undefined as never,
      expected: {
        span: 'story.abandon',
        ...TIMES,
        outcome: 'completed',
        failed: false,
        attemptId: 'a1',
      },
    },
    {
      activity: 'admitOpening',
      input: { initializationAdmissionId: 'adm' },
      result: {
        status: 'exists',
        storyId: 's',
        admissionId: 'adm2',
        attemptId: 'opening-attempt',
      },
      expected: {
        span: 'story.opening',
        ...TIMES,
        outcome: 'completed',
        failed: false,
        attemptId: 'opening-attempt',
      },
    },
    {
      activity: 'reconcile',
      input: undefined as never,
      result: {
        started: 0,
        openingsAdmitted: 0,
        holdsResolved: 0,
        attemptsClosed: 0,
        sealsPublished: 0,
        executionsDeleted: 0,
        failed: 2,
      },
      expected: {
        span: 'story.reconcile',
        ...TIMES,
        outcome: 'failed',
        failed: true,
      },
    },
    {
      activity: 'generateStep',
      input: {
        storyId: 's',
        attemptId: 'a',
        request: { stepId: 'a:s2' } as GenerateStepActivityInput['request'],
        try: 1,
      },
      result: { kind: 'answer', text: 'secret', responseMessages: [] },
      expected: {
        span: 'story.generate',
        ...TIMES,
        outcome: 'answer',
        failed: false,
        attemptId: 'a',
        step: 2,
        try: 1,
      },
    },
  ];
  for (const { activity, input, result, expected } of cases) {
    assert.deepEqual(
      present(
        activityTraceFrom(
          activity,
          input as never,
          { kind: 'returned', result: result },
          TIMES,
        ),
      ),
      expected,
    );
  }
  assert.equal(
    activityTraceFrom(
      'reconcile',
      undefined as never,
      {
        kind: 'returned',
        result: {
          started: 0,
          openingsAdmitted: 0,
          holdsResolved: 0,
          attemptsClosed: 0,
          sealsPublished: 0,
          executionsDeleted: 0,
          failed: 0,
        },
      },
      TIMES,
    ),
    undefined,
  );
  assert.deepEqual(
    present(
      activityTraceFrom(
        'publish',
        { attemptId: 'a' },
        { kind: 'thrown', error: new Error('secret publish failure') },
        TIMES,
      ),
    ),
    {
      span: 'story.publish',
      ...TIMES,
      outcome: 'unknown',
      failed: true,
      attemptId: 'a',
    },
  );
});

test('step facts ride on generateStep traces', () => {
  const facts = createStepFacts();
  facts.modelName = 'm';
  facts.dispatch = 'sent';
  facts.settlement = 'compatible';
  facts.costUsd = '0.01';
  const merged = activityTraceFrom(
    'generateStep',
    {
      storyId: 's',
      attemptId: 'a',
      request: { stepId: 'a:s1' } as GenerateStepActivityInput['request'],
      try: 1,
    },
    {
      kind: 'returned',
      result: { kind: 'answer', text: 'x', responseMessages: [] },
    },
    TIMES,
    facts,
  );
  assert.deepEqual(present(merged), {
    span: 'story.generate',
    ...TIMES,
    outcome: 'answer',
    failed: false,
    attemptId: 'a',
    step: 1,
    try: 1,
    modelName: 'm',
    dispatch: 'sent',
    settlement: 'compatible',
    costUsd: '0.01',
  });
});

async function tracedStep(
  custody: Partial<Record<keyof StepCustody, unknown>> = {},
  cost: object = KNOWN,
  invoker?: Partial<GenerateStepContext['invoker']>,
) {
  const { outcome, facts } = runStep(
    custody,
    cost,
    undefined,
    undefined,
    invoker,
  );
  await outcome;
  return present(facts);
}

test('step facts follow custody branches', async () => {
  assert.deepEqual(
    await tracedStep({
      reserveStep: () =>
        Promise.resolve({
          status: 'committed',
          value: { kind: 'refused', reason: 'x' },
        }),
    }),
    { dispatch: 'unknown', modelName: 'test/model', transport: 'scripted' },
  );
  {
    const { outcome, facts } = runStep({
      reserveStep: () => Promise.resolve({ status: 'commitUnknown' }),
    });
    await assert.rejects(outcome, StepUnacknowledged);
    assert.deepEqual(present(facts), {
      dispatch: 'unknown',
      modelName: 'test/model',
      transport: 'scripted',
      settlement: 'unacknowledged',
    });
  }
  assert.deepEqual(
    await tracedStep({
      authorizeStep: () => Promise.resolve({ kind: 'refused', reason: 'x' }),
    }),
    {
      dispatch: 'not_sent',
      modelName: 'test/model',
      transport: 'scripted',
    },
  );
  {
    const { outcome, facts } = runStep({
      authorizeStep: () => Promise.resolve({ kind: 'no_permit', reason: 'x' }),
    });
    await assert.rejects(outcome, StepUnacknowledged);
    assert.deepEqual(present(facts), {
      dispatch: 'unknown',
      modelName: 'test/model',
      transport: 'scripted',
      settlement: 'unresolved',
    });
  }
  {
    const { outcome, facts } = runStep({
      authorizeStep: () => Promise.resolve({ kind: 'commit_unknown' }),
    });
    await assert.rejects(outcome, StepUnacknowledged);
    assert.deepEqual(present(facts), {
      dispatch: 'unknown',
      modelName: 'test/model',
      transport: 'scripted',
      settlement: 'unacknowledged',
    });
  }
  {
    const { outcome, facts } = runStep({
      settleStep: () => Promise.resolve({ status: 'commitUnknown' }),
    });
    await assert.rejects(outcome, StepUnacknowledged);
    assert.deepEqual(present(facts), {
      dispatch: 'sent',
      modelName: 'test/model',
      transport: 'scripted',
      settlement: 'unacknowledged',
    });
  }
  assert.deepEqual(
    await tracedStep({
      settleStep: () =>
        Promise.resolve({
          status: 'committed',
          value: {
            kind: 'settled',
            financialDisposition: 'held',
            status: 'failed',
            reason: 'settled-held',
          },
        }),
    }),
    {
      dispatch: 'sent',
      modelName: 'test/model',
      transport: 'scripted',
      settlement: 'held',
    },
  );
  {
    const { outcome, facts } = runStep({}, KNOWN, undefined, undefined, {
      invokeNative: async (_request, ctx) => {
        await ctx.onEffectId('a');
        await ctx.onEffectId('b');
        return { ...native(KNOWN) } as never;
      },
    });
    assert.deepEqual(await outcome, {
      kind: 'failed',
      code: 'provider-identity-conflict',
    });
    assert.deepEqual(present(facts), {
      dispatch: 'unknown',
      dispatchConflict: true,
      modelName: 'test/model',
      transport: 'scripted',
      // The settlement committed; the conflict is in the dispatch fact.
      settlement: 'compatible',
    });
  }
  {
    // The lane still asks to release a try that authorization already released.
    const { outcome, facts } = runStep({
      authorizeStep: () => Promise.resolve({ kind: 'refused', reason: 'x' }),
      releaseUnsentStep: () =>
        Promise.resolve({
          status: 'committed',
          value: { kind: 'dispatched' },
        }),
    });
    await assert.rejects(outcome, StepUnacknowledged);
    assert.deepEqual(present(facts), {
      dispatch: 'not_sent',
      modelName: 'test/model',
      transport: 'scripted',
    });
  }
});

const unresolvedSettlement = () =>
  Promise.resolve({
    status: 'committed',
    value: {
      kind: 'settled',
      financialDisposition: 'unresolved',
      status: 'failed',
      reason: 'pending',
    },
  });

test('step facts for a scripted send carry the exact cost and known tokens', async () => {
  const { outcome, facts, settled } = runStep(
    {},
    { state: 'known', value: '0.012345' },
    { input: 11, output: 7 },
  );
  assert.equal((await outcome).kind, 'proposals');
  assert.equal(settled.length, 1);
  assert.deepEqual(present(facts), {
    dispatch: 'sent',
    modelName: 'test/model',
    transport: 'scripted',
    settlement: 'compatible',
    costUsd: '0.012345',
    inputTokens: 11,
    outputTokens: 7,
  });
});

test('step facts for a scripted send omit tokens that were not reported', async () => {
  const { outcome, facts } = runStep();
  await outcome;
  const seen = present(facts) as StepFacts;
  assert.equal(seen.costUsd, '0.01');
  assert.equal(seen.inputTokens, undefined);
  assert.equal(seen.outputTokens, undefined);
});

test('step facts for an acknowledged unsent release have no charge or settlement', async () => {
  const { outcome, facts, order, settled } = runStep({
    authorizeStep: () => Promise.resolve({ kind: 'denied', reason: 'x' }),
  });
  assert.deepEqual(await outcome, { kind: 'refused', code: 'x' });
  assert.ok(order.includes('releaseUnsentStep'));
  assert.deepEqual(settled, []);
  assert.deepEqual(present(facts), {
    dispatch: 'not_sent',
    modelName: 'test/model',
    transport: 'scripted',
  });
});

test('step facts for a committed settlement refusal have no cost', async () => {
  const { outcome, facts } = runStep({
    settleStep: () =>
      Promise.resolve({
        status: 'committed',
        value: { kind: 'refused', reason: 'x' },
      }),
  });
  await outcome;
  assert.deepEqual(present(facts), {
    dispatch: 'sent',
    modelName: 'test/model',
    transport: 'scripted',
    settlement: 'refused',
  });
});

test('step facts for an unresolved settlement have no cost', async () => {
  const { outcome, facts } = runStep({
    settleStep: unresolvedSettlement,
  });
  await outcome;
  const seen = present(facts) as StepFacts;
  assert.equal(seen.settlement, 'unresolved');
  assert.equal(seen.costUsd, undefined);
});

test('step facts for an unknown settlement commit have no cost', async () => {
  const { outcome, facts } = runStep({
    settleStep: () => Promise.resolve({ status: 'commitUnknown' }),
  });
  await assert.rejects(outcome, StepUnacknowledged);
  const seen = present(facts) as StepFacts;
  assert.equal(seen.settlement, 'unacknowledged');
  assert.equal(seen.costUsd, undefined);
});

test('step facts for a native throw without an effect identity say dispatch unknown and no cost', async () => {
  const { outcome, facts } = runStep(
    { settleStep: unresolvedSettlement },
    KNOWN,
    undefined,
    undefined,
    {
      invokeNative: () => {
        return Promise.reject(new Error('native exploded'));
      },
    },
  );
  await outcome.catch(() => undefined);
  const seen = present(facts) as StepFacts;
  assert.equal(seen.dispatch, 'unknown');
  assert.equal(seen.costUsd, undefined);
});

test('step facts for a never-settling native call without an effect identity say dispatch unknown and no cost', async () => {
  const caller = new AbortController();
  let entered: (() => void) | undefined;
  const inside = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const { outcome, facts } = runStep(
    { settleStep: unresolvedSettlement },
    KNOWN,
    undefined,
    undefined,
    {
      invokeNative: () => {
        assert.ok(entered, 'entered gate missing');
        entered();
        return Promise.resolve(new Promise<never>(() => undefined));
      },
    },
    createStepFacts(),
    caller.signal,
  );
  await inside;
  caller.abort();
  // The real hang ends at the Models lane's own bounded cleanup deadline.
  await outcome.catch(() => undefined);
  const seen = present(facts) as StepFacts;
  assert.equal(seen.dispatch, 'unknown');
  assert.equal(seen.costUsd, undefined);
});

test('a token count is kept only when reported once, canonical and bounded', () => {
  const known = (value: string) => ({
    state: 'known',
    name: 'input_tokens',
    value,
  });
  assert.equal(tokenCount([known('0')], 'input_tokens'), 0);
  assert.equal(tokenCount([known('2147483647')], 'input_tokens'), 2147483647);
  for (const value of ['', '01', '1e3', '-1', '1.5', '2147483648']) {
    assert.equal(tokenCount([known(value)], 'input_tokens'), undefined, value);
  }
  assert.equal(tokenCount([known('1'), known('1')], 'input_tokens'), undefined);
  assert.equal(tokenCount([], 'input_tokens'), undefined);
});

test('a throwing trace callback does not change Activity results or reports', async () => {
  const reports: ActivityReport[] = [];
  const activities = createActivities({
    db: ownedDb({ set_id: 'set', base_edition: 1, collection_id: 'c' }),
    authority: { scripted: ACTIVITY_POLICY },
    invokers: {
      scripted: {
        invokeNative: () => Promise.resolve({ kind: 'ok' }),
      } as never,
    },
    runtime: () => ({ run: RUN }),
    reportActivity: (report: ActivityReport) => reports.push(report),
    traceActivity: () => {
      throw new Error('trace exploded');
    },
    operations: {
      readCapture: () => Promise.resolve(CAPTURE),
      bindAttempt: () =>
        Promise.resolve({
          status: 'committed',
          value: {
            kind: 'bound',
            storyId: 's',
            deadline: '2030-01-01T00:00:00Z',
          },
        }),
      composeWriterMission: async () => ({
        mission: 'secret mission',
        definition: await writerToolDefinition('initialization', false),
        direction: '',
        tracker: new ReadObservationTracker({
          resolve: () => Promise.resolve(undefined),
        }),
        bindings: {
          toolsFor: () => ({}),
          invoke: () =>
            Promise.resolve({ outcome: { kind: 'ok', output: null } }),
        },
      }),
    },
  } as unknown as StoryPlayActivityDeps);
  const bound = await activities.bind({ attemptId: 'a' });
  assert.equal(bound.kind, 'bound');
  assert.equal(reports[1]?.event, 'completed');
  assert.doesNotMatch(JSON.stringify(reports), /secret/);
});

test('wrapped Activities emit traces without input, result or error text', async () => {
  const traces: TraceRecord[] = [];
  const activities = createActivities({
    db: ownedDb({ set_id: null }),
    authority: {
      scripted: {
        policy: ACTIVITY_POLICY,
        funding: undefined,
      },
    },
    invokers: {
      scripted: {
        invokeNative: () => Promise.resolve({ kind: 'ok' }),
      } as never,
    },
    runtime: () => ({ run: RUN }),
    traceActivity: (trace: TraceRecord) => traces.push(trace),
    operations: {
      bindAttempt: () =>
        Promise.resolve({
          status: 'committed',
          value: { kind: 'refused', reason: 'secret-refusal-reason' },
        }),
    },
  } as unknown as StoryPlayActivityDeps);
  await activities.bind({ attemptId: 'a1' });
  assert.equal(traces.length, 1);
  const bindTrace = headRow(traces, 'expected bind trace');
  assert.equal(bindTrace.name, 'story.bind');
  assert.equal(bindTrace.failed, false);
  assert.deepEqual(present(bindTrace.attributes), {
    'offscreen.attempt_id': 'a1',
    'session.id': 'a1',
    'offscreen.outcome': 'refused',
  });
  assert.doesNotMatch(JSON.stringify(traces), /secret-refusal-reason/);
});

test('a writer runs only the tools its admission was granted, cached or rebuilt', async () => {
  // An admission of the actual tools runs.
  const granted = writerRig();
  await granted.activities.invokeTool(toolInput());
  assert.equal(granted.invoked.length, 1);

  // Rebuilt with a changed descriptor: a known refusal with no
  // effect; no Run binds, no model call is dispatched and no tool operation runs.
  const changed = (d: ExecutionDefinition): ExecutionDefinition => ({
    ...d,
    tools: d.tools.map((t, i) => (i === 0 ? { ...t, bytes: t.bytes + 1 } : t)),
  });
  const rig = writerRig({ alter: changed });
  assert.deepEqual(await rig.activities.bind({ attemptId: 'a' }), {
    kind: 'refused',
    reason: 'manifest_mismatch',
  });
  assert.deepEqual(
    await rig.activities.generateStep({
      storyId: 's',
      attemptId: 'a',
      request: { stepId: 'step-1' } as never,
      try: 1,
    }),
    { kind: 'refused', code: 'composition-mismatch' },
  );
  for (const activity of ['invokeTool', 'seal'] as const) {
    assert.deepEqual(await rig.activities[activity](toolInput()), {
      outcome: {
        kind: 'denied',
        code: 'composition-mismatch',
        effect: 'none',
      },
      observations: [],
    });
  }
  assert.deepEqual([rig.dispatched.length, rig.invoked.length], [0, 0]);

  // A cache hit is checked again: once the admission no longer matches, nothing runs.
  let stored: string | null = await admissionCompositionDigest(
    ACTIVITY_POLICY,
    'initialization',
    CAPTURE,
  );
  const cached = writerRig({ digest: () => Promise.resolve(stored) });
  await cached.activities.invokeTool(toolInput());
  stored = '0'.repeat(64);
  const refusedCall = await cached.activities.invokeTool(toolInput());
  assert.equal(refusedCall.outcome.kind, 'denied');
  assert.deepEqual([cached.composed.length, cached.invoked.length], [1, 1]);
});
