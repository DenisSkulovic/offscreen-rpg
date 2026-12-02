import assert from 'node:assert/strict';
import test from 'node:test';

import { createGuardedProvider } from '../../dist/execution/guarded-model.js';
import {
  createMonotonicRemainingClock,
  FIXTURE_ACTIVITY_TYPE,
  FIXTURE_TASK_QUEUE,
  FIXTURE_WORKFLOW_TYPE,
  SCHEDULE_TO_CLOSE_TIMEOUT_MS,
  START_TO_CLOSE_TIMEOUT_MS,
  PRE_CAS_MIN_REMAINING_MS,
  POST_COMMIT_MIN_REMAINING_MS,
} from '../../dist/temporal/activity-binding.js';
import { guardStoredResultFromReserveAttempt } from '../../dist/execution/guard-contract.js';
import { E1_PINNED_SOURCE_DIGEST } from '../../dist/requests/wire.js';
import { E1_RECIPE_REGISTRY } from '../../dist/requests/recipe-contract.js';
import { inferenceRoute } from '../../dist/index.js';

const CANARY_SECRET = 'canary-guard-leak-DEADBEEF-not-production';
const NAMESPACE_ID = '33333333-4444-4555-8666-777777777701';
const NAMESPACE_NAME = 'offscreen-fixture';
const WALL_BASE = 1_700_000_000_000;
const OPERATION_ID = '00000000-0000-4000-8000-000000000001';
const ATTEMPT_ID = '00000000-0000-4000-8000-000000000002';
const LIVE_HANDLE = Object.freeze({ __kind: 'reserve-handle' });
const PERMIT = Object.freeze({ __kind: 'dispatch-permit' });

const DIRECT_INSTRUCTIONS = E1_RECIPE_REGISTRY.recipes.find(
  (entry) => entry.id === 'direct.v1',
).instructions;
const RESULT_NAME = E1_RECIPE_REGISTRY.result.name;
const RESULT_SCHEMA = E1_RECIPE_REGISTRY.result.schema;

let globalFetchCalls = 0;
const priorGlobalFetch = globalThis.fetch;
globalThis.fetch = () => {
  globalFetchCalls += 1;
  throw new Error('global fetch must not be called');
};

test.after(() => {
  globalThis.fetch = priorGlobalFetch;
});

function responseFormatFromRegistry() {
  return {
    type: 'json',
    name: RESULT_NAME,
    schema: RESULT_SCHEMA,
  };
}

function directTerminalOptions(userText = 'hello') {
  return {
    maxOutputTokens: 1024,
    responseFormat: responseFormatFromRegistry(),
    toolChoice: { type: 'none' },
    prompt: [
      { role: 'system', content: DIRECT_INSTRUCTIONS },
      { role: 'user', content: [{ type: 'text', text: userText }] },
    ],
  };
}

function baseUsage() {
  return Object.freeze({
    inputTokens: 10,
    generatedTokens: 5,
    totalTokens: 15,
    reasoningTokens: null,
    cachedRead: null,
    cachedWrite: null,
    costLexeme: '0.00001',
    chargedMicrousd: '10000',
    calculatedMicrousd: '10000',
  });
}

function storedTerminalText(answer) {
  return Object.freeze({
    phase: 'terminal',
    content: Object.freeze([
      Object.freeze({ type: 'text', text: JSON.stringify({ answer }) }),
    ]),
    finishReason: 'stop',
    usage: baseUsage(),
  });
}

function transportOkBody(answer) {
  return JSON.stringify({
    id: 'gen-guard-ok',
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
          content: JSON.stringify({ answer }),
        },
      },
    ],
  });
}

function makeClock(wallStart = WALL_BASE, monoStart = 0) {
  let wall = wallStart;
  let mono = monoStart;
  return {
    wallMs: () => wall,
    monotonicMs: () => mono,
    setWall: (value) => {
      wall = value;
    },
    advanceWall: (ms) => {
      wall += ms;
    },
    advanceMono: (ms) => {
      mono += ms;
    },
  };
}

function fakeContext(clock, overrides = {}) {
  const controller = new AbortController();
  const scheduled = overrides.scheduledTimestampMs ?? clock.wallMs();
  const attemptScheduled =
    overrides.currentAttemptScheduledTimestampMs ?? clock.wallMs();
  return {
    info: {
      inWorkflow: overrides.inWorkflow ?? true,
      isLocal: overrides.isLocal ?? false,
      activityType: overrides.activityType ?? FIXTURE_ACTIVITY_TYPE,
      workflowType: overrides.workflowType ?? FIXTURE_WORKFLOW_TYPE,
      taskQueue: overrides.taskQueue ?? FIXTURE_TASK_QUEUE,
      namespace: overrides.namespace ?? NAMESPACE_NAME,
      attempt: overrides.attempt ?? 1,
      retryPolicy: { maximumAttempts: 1 },
      scheduleToCloseTimeoutMs: SCHEDULE_TO_CLOSE_TIMEOUT_MS,
      startToCloseTimeoutMs: START_TO_CLOSE_TIMEOUT_MS,
      scheduledTimestampMs: scheduled,
      currentAttemptScheduledTimestampMs: attemptScheduled,
      activityId: 'act-guard-fixture',
      workflowExecution: {
        workflowId: 'wf-guard-fixture',
        runId: 'run-guard-fixture',
      },
    },
    cancellationSignal: overrides.cancellationSignal ?? controller.signal,
    _controller: controller,
  };
}

function defaultInvocation(clock, overrides = {}) {
  return {
    operationId: OPERATION_ID,
    revision: 1,
    recipeId: 'direct.v1',
    sourceDigest: overrides.sourceDigest ?? E1_PINNED_SOURCE_DIGEST,
    phase: 'terminal',
    byteLimit: 32_768,
    deadlineMs: overrides.deadlineMs ?? clock.wallMs() + 120_000,
    dbNowMs: overrides.dbNowMs ?? clock.wallMs(),
    priorToolCall: null,
    existingAttempt: null,
  };
}

function defaultNative() {
  return {
    namespaceId: NAMESPACE_ID,
    namespaceName: NAMESPACE_NAME,
    workflowId: 'wf-guard-fixture',
    runNativeId: 'run-guard-fixture',
    workflowType: FIXTURE_WORKFLOW_TYPE,
    taskQueue: FIXTURE_TASK_QUEUE,
    activityId: 'act-guard-fixture',
    nativeAttempt: 1,
    activityType: FIXTURE_ACTIVITY_TYPE,
    isLocal: false,
    inWorkflow: true,
  };
}

function defaultReservation(wire) {
  return {
    operationId: OPERATION_ID,
    attemptId: ATTEMPT_ID,
    operationRevision: 1,
    attemptRevision: 1,
    native: defaultNative(),
    wire,
    ordinal: 1,
  };
}

function defaultReceipt(wire) {
  return {
    operationId: OPERATION_ID,
    attemptId: ATTEMPT_ID,
    native: defaultNative(),
    wire,
    ordinal: 1,
    dispatchAtMs: WALL_BASE,
    dispatchHash: 'aa'.repeat(32),
    platformRevision: 1,
    grantRevision: 1,
    planHash: 'bb'.repeat(32),
  };
}

function createFakeCustody({
  clock,
  callLog,
  handlers = {},
}) {
  const wireCapture = { value: null };
  const base = {
    async resolveInvocation(native) {
      callLog.push(['resolveInvocation', native.activityId]);
      if (handlers.resolveInvocation) return handlers.resolveInvocation(native);
      return { kind: 'ok', value: defaultInvocation(clock) };
    },
    async reserveAttempt(native, wire, revision) {
      callLog.push(['reserveAttempt', wire.wireHash, revision]);
      wireCapture.value = wire;
      if (handlers.reserveAttempt) return handlers.reserveAttempt(native, wire, revision);
      return {
        kind: 'ok',
        value: {
          kind: 'reserved',
          reservation: defaultReservation(wire),
          liveHandle: LIVE_HANDLE,
        },
      };
    },
    async authorizeDispatch(handle, budget) {
      callLog.push(['authorizeDispatch', budget.monotonicRemainingMs]);
      if (handlers.authorizeDispatch) return handlers.authorizeDispatch(handle, budget);
      return { kind: 'ok', value: PERMIT };
    },
    consumePermit(permit, wire) {
      callLog.push(['consumePermit', wire.wireHash]);
      if (handlers.consumePermit) return handlers.consumePermit(permit, wire);
      return { kind: 'ok', value: defaultReceipt(wire) };
    },
    async finishAttempt(receipt, observation, evidence) {
      callLog.push(['finishAttempt', observation.kind, evidence.transport]);
      if (handlers.finishAttempt) {
        return handlers.finishAttempt(receipt, observation, evidence);
      }
      return {
        kind: 'ok',
        value: {
          outcome: 'delivered',
          result: storedTerminalText('settled-default'),
        },
      };
    },
    get lastWire() {
      return wireCapture.value;
    },
  };
  return base;
}

function buildProvider({
  clock,
  custody,
  fakeFetch,
  readContext,
  observe,
}) {
  return createGuardedProvider({
    custody,
    trustedNative: { namespaceId: NAMESPACE_ID, namespaceName: NAMESPACE_NAME },
    credential: 'if-e1-provider-free-fixture',
    fetchFn: fakeFetch,
    clock: { wallMs: clock.wallMs, monotonicMs: clock.monotonicMs },
    readContext,
    observe,
  });
}

function assertNoCanary(value) {
  const text = JSON.stringify(value);
  assert.ok(!text.includes(CANARY_SECRET));
}

function assertPostAfterConsume(callLog, postCount) {
  const consumeIndex = callLog.findIndex(([name]) => name === 'consumePermit');
  assert.ok(consumeIndex >= 0, 'consumePermit must run');
  const postNames = callLog.filter(([name]) => name === 'fetch');
  if (postCount === 0) {
    assert.equal(postNames.length, 0);
    return;
  }
  assert.equal(postCount, 1);
  assert.ok(consumeIndex < callLog.length - 1);
}

test('SR-L01 fresh reservation alone does not deliver model content', () => {
  const reserved = {
    kind: 'ok',
    value: {
      kind: 'reserved',
      reservation: defaultReservation({
        wireHash: 'cc'.repeat(32),
        wireBytes: 128,
        phase: 'terminal',
        routeHash: 'dd'.repeat(32),
      }),
      liveHandle: LIVE_HANDLE,
    },
  };
  const parsed = guardStoredResultFromReserveAttempt(reserved);
  assert.equal(parsed.kind, 'refused');
  assert.equal(parsed.code, 'not-terminal');
});

test('post-commit transport uses calculated budget not fixed twenty second deadline', async () => {
  const callLog = [];
  let postCount = 0;
  let abortObserved = false;
  const reducedTransportBudgetMs = 300;
  const clock = makeClock();
  const custody = createFakeCustody({
    clock,
    callLog,
    handlers: {
      authorizeDispatch: async (handle, budget) => {
        clock.advanceWall(
          START_TO_CLOSE_TIMEOUT_MS -
            POST_COMMIT_MIN_REMAINING_MS -
            reducedTransportBudgetMs,
        );
        return { kind: 'ok', value: PERMIT };
      },
      finishAttempt: async () => ({
        kind: 'ok',
        value: { outcome: 'uncertain', code: 'provider-unknown' },
      }),
    },
  });
  const startedAtMs = performance.now();
  const fakeFetch = async (_url, options) => {
    postCount += 1;
    callLog.push(['fetch']);
    assert.ok(options.signal);
    return await new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        abortObserved = true;
        reject(new DOMException('aborted', 'AbortError'));
      });
    });
  };
  const provider = buildProvider({
    clock,
    custody,
    fakeFetch,
    readContext: () => fakeContext(clock),
  });
  await assert.rejects(() => modelGenerate(provider, directTerminalOptions()), {
    name: 'GuardModelRefusal',
  });
  const elapsedMs = performance.now() - startedAtMs;
  assert.equal(postCount, 1);
  assert.ok(abortObserved);
  assert.ok(elapsedMs < 5_000, 'must abort under reduced budget, not twenty seconds');
  assert.ok(elapsedMs < reducedTransportBudgetMs + 2_000);
  assert.equal(
    callLog.filter(([name]) => name === 'consumePermit').length,
    1,
  );
  assert.equal(callLog.filter(([name]) => name === 'finishAttempt').length, 1);
  assert.equal(globalFetchCalls, 0);
});

test('successful direct generation posts once after consume and returns settled result', async () => {
  const callLog = [];
  let postCount = 0;
  const clock = makeClock();
  const observations = [];
  const custody = createFakeCustody({
    clock,
    callLog,
    handlers: {
      finishAttempt: async () => ({
        kind: 'ok',
        value: {
          outcome: 'delivered',
          result: storedTerminalText('settled-after-finish'),
        },
      }),
    },
  });
  const fakeFetch = async (url, options) => {
    postCount += 1;
    callLog.push(['fetch', url, options.method]);
    assert.equal(url, inferenceRoute.origin);
    return new Response(transportOkBody('transport-never-used'), {
      status: 200,
      headers: new Headers({
        'x-generation-id': 'gen-guard-ok',
        'x-canary-header': CANARY_SECRET,
      }),
    });
  };
  const provider = buildProvider({
    clock,
    custody,
    fakeFetch,
    readContext: () => fakeContext(clock),
    observe: (event) => observations.push(event),
  });
  const model = provider.languageModel(inferenceRoute.model);
  const result = await model.doGenerate(directTerminalOptions());
  assert.equal(postCount, 1);
  assertPostAfterConsume(callLog, postCount);
  assert.equal(result.content.length, 1);
  assert.equal(result.content[0].type, 'text');
  assert.equal(result.content[0].text, JSON.stringify({ answer: 'settled-after-finish' }));
  assert.equal(callLog.at(-1)?.[0], 'finishAttempt');
  assert.ok(observations.some((event) => event.phase === 'settled'));
  assertNoCanary(result);
  assertNoCanary(observations);
  assert.equal(globalFetchCalls, 0);
});

test('historical terminal replay with mismatched stored shape refuses before transport', async () => {
  for (const replayed of [
    Object.freeze({
      phase: 'terminal',
      content: Object.freeze([
        Object.freeze({
          type: 'tool-call',
          toolName: 'read_source',
          toolCallId: 'call_abc123',
          input: JSON.stringify({ id: 'src-1' }),
        }),
      ]),
      finishReason: 'tool-calls',
      usage: baseUsage(),
    }),
    Object.freeze({
      ...storedTerminalText('wrong-finish'),
      finishReason: 'tool-calls',
    }),
  ]) {
    let postCount = 0;
    const callLog = [];
    const clock = makeClock();
    const custody = createFakeCustody({
      clock,
      callLog,
      handlers: {
        reserveAttempt: async (_native, wire) => ({
          kind: 'ok',
          value: {
            kind: 'terminal',
            outcome: 'delivered',
            result: replayed,
          },
        }),
      },
    });
    const fakeFetch = async () => {
      postCount += 1;
      throw new Error(CANARY_SECRET);
    };
    const provider = buildProvider({
      clock,
      custody,
      fakeFetch,
      readContext: () => fakeContext(clock),
    });
    await assert.rejects(() => modelGenerate(provider, directTerminalOptions()), {
      message: 'provider-invalid',
    });
    assert.equal(postCount, 0);
    assert.deepEqual(
      callLog.map(([name]) => name),
      ['resolveInvocation', 'reserveAttempt'],
    );
  }
});

test('fresh finishAttempt delivered shape mismatch refuses after one post', async () => {
  let postCount = 0;
  const callLog = [];
  const clock = makeClock();
  const custody = createFakeCustody({
    clock,
    callLog,
    handlers: {
      finishAttempt: async () => ({
        kind: 'ok',
        value: {
          outcome: 'delivered',
          result: Object.freeze({
            phase: 'terminal',
            content: Object.freeze([
              Object.freeze({
                type: 'tool-call',
                toolName: 'read_source',
                toolCallId: 'call_abc123',
                input: JSON.stringify({ id: 'src-1' }),
              }),
            ]),
            finishReason: 'tool-calls',
            usage: baseUsage(),
          }),
        },
      }),
    },
  });
  const fakeFetch = async () => {
    postCount += 1;
    return new Response(transportOkBody('should-not-deliver'), {
      status: 200,
      headers: new Headers({ 'x-generation-id': 'gen-mismatch' }),
    });
  };
  const provider = buildProvider({
    clock,
    custody,
    fakeFetch,
    readContext: () => fakeContext(clock),
  });
  await assert.rejects(() => modelGenerate(provider, directTerminalOptions()), {
    message: 'provider-invalid',
  });
  assert.equal(postCount, 1);
  assert.equal(callLog.filter(([name]) => name === 'finishAttempt').length, 1);
  assert.equal(globalFetchCalls, 0);
});

test('historical delivered replay uses zero posts and stored settled content', async () => {
  const callLog = [];
  let postCount = 0;
  const clock = makeClock();
  const replayed = storedTerminalText('replayed-settled');
  const custody = createFakeCustody({
    clock,
    callLog,
    handlers: {
      reserveAttempt: async (_native, wire) => ({
        kind: 'ok',
        value: {
          kind: 'terminal',
          outcome: 'delivered',
          result: replayed,
        },
      }),
    },
  });
  const fakeFetch = async () => {
    postCount += 1;
    throw new Error(CANARY_SECRET);
  };
  const provider = buildProvider({
    clock,
    custody,
    fakeFetch,
    readContext: () => fakeContext(clock),
  });
  const result = await modelGenerate(provider, directTerminalOptions());
  assert.equal(postCount, 0);
  assert.equal(result.content[0].text, JSON.stringify({ answer: 'replayed-settled' }));
  assert.deepEqual(
    callLog.map(([name]) => name),
    ['resolveInvocation', 'reserveAttempt'],
  );
});

test('known-invalid and unknown finishAttempt outcomes expose no SDK content', async () => {
  for (const handler of [
    async () => ({
      kind: 'ok',
      value: { outcome: 'failed-known-usage', code: 'provider-invalid' },
    }),
    async () => ({
      kind: 'ok',
      value: { outcome: 'uncertain', code: 'commit-unknown' },
    }),
  ]) {
    let postCount = 0;
    const callLog = [];
    const clock = makeClock();
    const custody = createFakeCustody({
      clock,
      callLog,
      handlers: { finishAttempt: handler },
    });
    const fakeFetch = async () => {
      postCount += 1;
      return new Response(transportOkBody('x'), { status: 200 });
    };
    const provider = buildProvider({
      clock,
      custody,
      fakeFetch,
      readContext: () => fakeContext(clock),
    });
    await assert.rejects(() => modelGenerate(provider, directTerminalOptions()), {
      name: 'GuardModelRefusal',
    });
  }
});

test('no permit failed consume cancellation ambiguous commit and deadline after commit never post', async () => {
  const scenarios = [
    {
      name: 'no permit',
      handler: { authorizeDispatch: async () => ({ kind: 'refused', code: 'not-authorized' }) },
    },
    {
      name: 'failed consume',
      handler: { consumePermit: () => ({ kind: 'unknown', code: 'commit-unknown' }) },
    },
    {
      name: 'ambiguous authorize',
      handler: { authorizeDispatch: async () => ({ kind: 'unknown', code: 'commit-unknown' }) },
    },
    {
      name: 'cancellation before commit',
      setup: ({ context }) => {
        context._controller.abort();
      },
      expectFinishUnknown: true,
    },
    {
      name: 'deadline after commit',
      handler: {
        consumePermit: (permit, wire, clockRef) => {
          clockRef.advanceWall(
            START_TO_CLOSE_TIMEOUT_MS - POST_COMMIT_MIN_REMAINING_MS + 500,
          );
          return { kind: 'ok', value: defaultReceipt(wire) };
        },
      },
      expectFinishUnknown: true,
    },
  ];

  for (const scenario of scenarios) {
    let postCount = 0;
    const callLog = [];
    const clock = makeClock();
    const context = fakeContext(clock);
    scenario.setup?.({ clock, context });
    let finishObservationKind = null;
    const handler = { ...scenario.handler };
    if (handler.consumePermit) {
      const bound = handler.consumePermit;
      handler.consumePermit = (permit, wire) => bound(permit, wire, clock);
    }
    const custody = createFakeCustody({
      clock,
      callLog,
      handlers: {
        ...handler,
        finishAttempt: async (_receipt, observation) => {
          finishObservationKind = observation.kind;
          return {
            kind: 'ok',
            value: { outcome: 'uncertain', code: 'provider-unknown' },
          };
        },
      },
    });
    const fakeFetch = async () => {
      postCount += 1;
      return new Response(transportOkBody('x'), { status: 200 });
    };
    const provider = buildProvider({
      clock,
      custody,
      fakeFetch,
      readContext: () => context,
    });
    await assert.rejects(() => modelGenerate(provider, directTerminalOptions()), {
      name: 'GuardModelRefusal',
    });
    assert.equal(postCount, 0, scenario.name);
    if (scenario.expectFinishUnknown) {
      assert.equal(finishObservationKind, 'unknown', scenario.name);
      assert.ok(callLog.some(([name]) => name === 'consumePermit'), scenario.name);
      assert.ok(callLog.some(([name]) => name === 'finishAttempt'), scenario.name);
    }
  }
});

test('authorize monotonic elapsed exceeds wall advance and skips transport', async () => {
  const callLog = [];
  let postCount = 0;
  let finishObservationKind = null;
  const clock = makeClock();
  const custody = createFakeCustody({
    clock,
    callLog,
    handlers: {
      authorizeDispatch: async (_handle, budget) => {
        assert.ok(
          budget.monotonicRemainingMs >= PRE_CAS_MIN_REMAINING_MS,
          'permit authorization must still see pre-CAS budget',
        );
        clock.advanceMono(30_000);
        clock.advanceWall(10_000);
        return { kind: 'ok', value: PERMIT };
      },
      finishAttempt: async (_receipt, observation) => {
        finishObservationKind = observation.kind;
        return {
          kind: 'ok',
          value: { outcome: 'uncertain', code: 'provider-unknown' },
        };
      },
    },
  });
  const fakeFetch = async () => {
    postCount += 1;
    return new Response(transportOkBody('must-not-ship'), { status: 200 });
  };
  const provider = buildProvider({
    clock,
    custody,
    fakeFetch,
    readContext: () => fakeContext(clock),
  });
  await assert.rejects(() => modelGenerate(provider, directTerminalOptions()), {
    name: 'GuardModelRefusal',
  });
  assert.equal(postCount, 0);
  assert.equal(finishObservationKind, 'unknown');
  assert.equal(callLog.filter(([name]) => name === 'finishAttempt').length, 1);
  assert.equal(globalFetchCalls, 0);
});

test('clock callback exception during start releases guard for a follow-up call', async () => {
  let monoCalls = 0;
  const clock = makeClock();
  const throwingClock = {
    wallMs: clock.wallMs,
    monotonicMs: () => {
      monoCalls += 1;
      if (monoCalls === 1) {
        throw new Error('one-time clock fault');
      }
      return clock.monotonicMs();
    },
  };
  let postCount = 0;
  const custody = createFakeCustody({ clock, callLog: [] });
  const fakeFetch = async () => {
    postCount += 1;
    return new Response(transportOkBody('recovered'), {
      status: 200,
      headers: new Headers({ 'x-generation-id': 'gen-recovered' }),
    });
  };
  const provider = createGuardedProvider({
    custody,
    trustedNative: { namespaceId: NAMESPACE_ID, namespaceName: NAMESPACE_NAME },
    credential: 'if-e1-provider-free-fixture',
    fetchFn: fakeFetch,
    clock: throwingClock,
    readContext: () => fakeContext(clock),
  });
  await assert.rejects(
    () => modelGenerate(provider, directTerminalOptions()),
    /one-time clock fault/,
  );
  const result = await modelGenerate(provider, directTerminalOptions());
  assert.equal(postCount, 1);
  assert.equal(result.content[0].type, 'text');
});

test('createMonotonicRemainingClock applies conservative wall progression', () => {
  const DEADLINE = WALL_BASE + 100_000;
  const state = { wall: WALL_BASE, mono: 1_000 };
  const clock = {
    wallMs: () => state.wall,
    monotonicMs: () => state.mono,
  };

  const monoClock = createMonotonicRemainingClock(DEADLINE, clock);
  assert.ok(monoClock);
  const initial = monoClock.remainingMs();
  assert.equal(initial, 100_000);

  state.mono += 5_000;
  state.wall += 5_000;
  assert.equal(monoClock.remainingMs(), 95_000);

  state.mono += 1_000;
  state.wall += 60_000;
  assert.equal(monoClock.remainingMs(), 35_000);

  state.mono += 1_000;
  state.wall -= 30_000;
  assert.equal(monoClock.remainingMs(), 34_000);

  state.mono -= 1;
  assert.equal(monoClock.remainingMs(), 0);
  assert.equal(monoClock.remainingMs(), 0);

  const invalidWall = createMonotonicRemainingClock(DEADLINE, {
    wallMs: () => 0,
    monotonicMs: () => 0,
  });
  assert.equal(invalidWall, null);

  let sample = 0;
  const badSample = createMonotonicRemainingClock(DEADLINE, {
    wallMs: () => WALL_BASE,
    monotonicMs: () => {
      sample += 1;
      return sample === 1 ? 0 : Number.NaN;
    },
  });
  assert.ok(badSample);
  assert.equal(badSample.remainingMs(), 0);
  assert.equal(badSample.remainingMs(), 0);
});

test('overlapping doGenerate refuses the second call without a second post', async () => {
  let postCount = 0;
  const clock = makeClock();
  let releaseFetch;
  const fetchGate = new Promise((resolve) => {
    releaseFetch = resolve;
  });
  const custody = createFakeCustody({ clock, callLog: [] });
  const fakeFetch = async () => {
    postCount += 1;
    await fetchGate;
    return new Response(transportOkBody('x'), { status: 200 });
  };
  const provider = buildProvider({
    clock,
    custody,
    fakeFetch,
    readContext: () => fakeContext(clock),
  });
  const model = provider.languageModel(inferenceRoute.model);
  const options = directTerminalOptions();
  const first = model.doGenerate(options);
  await assert.rejects(() => model.doGenerate(options), {
    message: 'concurrent-refused',
    name: 'GuardModelRefusal',
  });
  releaseFetch();
  await first;
  assert.equal(postCount, 1);
});

test('binding and deadline refusals never post', async () => {
  const bindingCases = [
    { namespace: 'wrong-ns', code: 'identity-mismatch' },
    { isLocal: true, code: 'local-activity' },
    { activityType: 'notModel', code: 'unsupported-model' },
    { inWorkflow: false, code: 'unbound' },
  ];
  for (const bindingCase of bindingCases) {
    let postCount = 0;
    const clock = makeClock();
    const custody = createFakeCustody({ clock, callLog: [] });
    const fakeFetch = async () => {
      postCount += 1;
      return new Response(transportOkBody('x'), { status: 200 });
    };
    const provider = buildProvider({
      clock,
      custody,
      fakeFetch,
      readContext: () => fakeContext(clock, bindingCase),
    });
    await assert.rejects(() => modelGenerate(provider, directTerminalOptions()), {
      name: 'GuardModelRefusal',
    });
    assert.equal(postCount, 0, bindingCase.code);
  }

  const clockSkew = makeClock();
  const custodySkew = createFakeCustody({
    clock: clockSkew,
    callLog: [],
    handlers: {
      resolveInvocation: async () => ({
        kind: 'ok',
        value: defaultInvocation(clockSkew, { dbNowMs: clockSkew.wallMs() + 50_000 }),
      }),
    },
  });
  let postSkew = 0;
  const providerSkew = buildProvider({
    clock: clockSkew,
    custody: custodySkew,
    fakeFetch: async () => {
      postSkew += 1;
      return new Response(transportOkBody('x'), { status: 200 });
    },
    readContext: () => fakeContext(clockSkew),
  });
  await assert.rejects(() => modelGenerate(providerSkew, directTerminalOptions()), {
    message: 'clock-skew',
  });
  assert.equal(postSkew, 0);

  const clockExhausted = makeClock();
  const scheduleAnchor = clockExhausted.wallMs();
  clockExhausted.setWall(
    scheduleAnchor + START_TO_CLOSE_TIMEOUT_MS - PRE_CAS_MIN_REMAINING_MS + 1,
  );
  const custodyExhausted = createFakeCustody({ clock: clockExhausted, callLog: [] });
  let postExhausted = 0;
  const providerExhausted = buildProvider({
    clock: clockExhausted,
    custody: custodyExhausted,
    fakeFetch: async () => {
      postExhausted += 1;
      return new Response(transportOkBody('x'), { status: 200 });
    },
    readContext: () =>
      fakeContext(clockExhausted, {
        scheduledTimestampMs: scheduleAnchor,
        currentAttemptScheduledTimestampMs: scheduleAnchor,
      }),
  });
  await assert.rejects(() => modelGenerate(providerExhausted, directTerminalOptions()), {
    message: 'deadline',
  });
  assert.equal(postExhausted, 0);
});

test('changed source digest or instructions never reach transport', async () => {
  const clock = makeClock();
  let postDigest = 0;
  const custodyDigest = createFakeCustody({
    clock,
    callLog: [],
    handlers: {
      resolveInvocation: async () => ({
        kind: 'ok',
        value: defaultInvocation(clock, { sourceDigest: 'f'.repeat(64) }),
      }),
    },
  });
  const providerDigest = buildProvider({
    clock,
    custody: custodyDigest,
    fakeFetch: async () => {
      postDigest += 1;
      return new Response(transportOkBody('x'), { status: 200 });
    },
    readContext: () => fakeContext(clock),
  });
  await assert.rejects(() => modelGenerate(providerDigest, directTerminalOptions()), {
    message: 'source-digest-mismatch',
  });
  assert.equal(postDigest, 0);

  let postInstructions = 0;
  const callLog = [];
  const custodyOk = createFakeCustody({ clock, callLog });
  const providerInstructions = buildProvider({
    clock,
    custody: custodyOk,
    fakeFetch: async () => {
      postInstructions += 1;
      return new Response(transportOkBody('x'), { status: 200 });
    },
    readContext: () => fakeContext(clock),
  });
  const badOptions = directTerminalOptions();
  badOptions.prompt[0].content = 'Tampered instructions that must not ship.';
  await assert.rejects(() => modelGenerate(providerInstructions, badOptions), {
    name: 'GuardModelRefusal',
  });
  assert.equal(postInstructions, 0);
  assert.ok(!callLog.some(([name]) => name === 'reserveAttempt'));
});

test('raw transport canary never appears in observer events or SDK errors', async () => {
  const clock = makeClock();
  const observations = [];
  const custody = createFakeCustody({
    clock,
    callLog: [],
    handlers: {
      finishAttempt: async () => ({
        kind: 'ok',
        value: { outcome: 'uncertain', code: 'provider-unknown' },
      }),
    },
  });
  const provider = buildProvider({
    clock,
    custody,
    fakeFetch: async () => {
      throw new Error(`provider exploded ${CANARY_SECRET}`);
    },
    readContext: () => fakeContext(clock),
    observe: (event) => observations.push(event),
  });
  let sdkError;
  try {
    await modelGenerate(provider, directTerminalOptions());
  } catch (error) {
    sdkError = error;
  }
  assert.ok(sdkError);
  assertNoCanary(sdkError);
  assertNoCanary(observations);
});

async function modelGenerate(provider, options) {
  const model = provider.languageModel(inferenceRoute.model);
  return model.doGenerate(options);
}