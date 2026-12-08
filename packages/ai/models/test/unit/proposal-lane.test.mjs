import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import test from 'node:test';

import {
  openProposalLane,
  stepOperation,
} from '../../dist/execution/execute-generation.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const NOT_SENT = { kind: 'not-sent', acknowledged: true };
const COMPAT = { kind: 'settled-compatible', acknowledged: true };
const EXEC = { namespace: 'ns', workflowId: 'wf', runId: 'run-1' };
const known = (value) => ({ state: 'known', value });
const ABSENT = { state: 'absent' };

function makeClock(start = 1_000_000) {
  let now = start;
  const timers = [];
  return {
    start,
    wallNow: () => now,
    monoNow: () => now,
    sleep(ms, signal) {
      return new Promise((resolve) => {
        if (signal.aborted) return resolve(false);
        const timer = { at: now + ms, fire: () => resolve(true) };
        timers.push(timer);
        signal.addEventListener(
          'abort',
          () => {
            const i = timers.indexOf(timer);
            if (i >= 0) timers.splice(i, 1);
            resolve(false);
          },
          { once: true },
        );
      });
    },
    async advance(ms) {
      const target = now + ms;
      for (;;) {
        await tick();
        const due = timers
          .filter((t) => t.at <= target)
          .sort((a, b) => a.at - b.at)[0];
        if (due === undefined) break;
        timers.splice(timers.indexOf(due), 1);
        now = Math.max(now, due.at);
        due.fire();
      }
      now = target;
      await tick();
    },
  };
}

function policyFor(clock, overrides = {}) {
  return {
    deadlineAt: clock.start + 10_000,
    marginMs: 100,
    attemptCapMs: 5_000,
    maxLogicalAttempts: 3,
    maxPhysicalOrdinals: 3,
    quantityCeiling: 100,
    quantityPerAttempt: 10,
    backoffBaseMs: 100,
    backoffMaxMs: 1_000,
    maxRetryAfterMs: 60_000,
    cleanupMs: 2_000,
    maxPreviewCount: 10,
    maxPreviewBytes: 1_024,
    ...overrides,
  };
}

const key = (e) => `${e?.namespace}/${e?.workflowId}/${e?.runId}`;

/** The port record: the durable state `bindStep` and `settleAttempt` write through. */
function makeRecord(clock, policy = policyFor(clock), executor = EXEC) {
  return {
    executor,
    policy,
    nextLogical: 1,
    nextPhysical: 1,
    quantity: 0,
    sticky: undefined,
    inFlight: undefined,
    seen: new Set(),
    authorized: new Set(),
    closed: false,
    log: [],
  };
}

/** A port set over a record, closed over its own executor (the fence). */
function makePorts(clock, record, script = {}, executor = EXEC) {
  const mine = key(executor);
  const ports = {
    record,
    clock,
    invocations: [],
    settlements: [],
    events: [],
    selectTools: (names) =>
      names.every((n) => ['read', 'write'].includes(n))
        ? Object.fromEntries(names.map((n) => [n, { schemaOnly: n }]))
        : undefined,
    outputSpec: { spec: 'object' },
    async openTask() {
      ports.events.push('open');
      return script.open ?? { kind: 'opened', operationId: 'op-1' };
    },
    async inspectTask() {
      ports.events.push('inspect');
      return 'running';
    },
    async bindStep(operationId, exec, logicalAttemptId) {
      ports.events.push(`bind:${logicalAttemptId}`);
      // Serialized and atomic: no await between check and allocation.
      if (key(exec) !== key(record.executor))
        return { kind: 'denied', reason: 'executor' };
      if (record.closed) return { kind: 'denied', reason: 'closed' };
      if (record.seen.has(logicalAttemptId))
        return { kind: 'denied', reason: 'duplicate' };
      if (record.sticky !== undefined)
        return { kind: 'denied', reason: 'sticky-stop' };
      if (record.inFlight !== undefined)
        return { kind: 'denied', reason: 'in-flight' };
      const p = record.policy;
      if (
        record.nextLogical > p.maxLogicalAttempts ||
        record.nextPhysical > p.maxPhysicalOrdinals ||
        record.quantity + p.quantityPerAttempt > p.quantityCeiling
      )
        return { kind: 'denied', reason: 'limit' };
      const logicalOrdinal = record.nextLogical++;
      const physicalOrdinal = record.nextPhysical++;
      record.seen.add(logicalAttemptId);
      record.inFlight = logicalAttemptId;
      return {
        kind: 'bound',
        policy: p,
        logicalOrdinal,
        physicalOrdinal,
        quantity: record.quantity,
        lease: `lease:${logicalOrdinal}:${mine}`,
      };
    },
    leased: (attempt) => attempt.lease?.endsWith(`:${key(record.executor)}`),
    async reserveAttempt(attempt) {
      ports.events.push(`reserve:${attempt.logicalOrdinal}`);
      if (!ports.leased(attempt)) return 'denied';
      await script.onReserve?.(attempt);
      return script.reserve ?? 'reserved';
    },
    async authorizeDispatch(attempt) {
      ports.events.push(`authorize:${attempt.logicalOrdinal}`);
      if (!ports.leased(attempt)) return 'denied';
      if (record.authorized.has(attempt.logicalAttemptId)) return 'denied';
      record.authorized.add(attempt.logicalAttemptId);
      await script.onAuthorize?.(attempt);
      return script.authorize ?? 'authorized';
    },
    async settleAttempt(attempt, observation) {
      ports.events.push(`settle:${attempt.logicalOrdinal}`);
      ports.settlements.push({ attempt, observation });
      if (!ports.leased(attempt)) return { kind: 'ack-unknown' };
      await script.onSettle?.(attempt, observation);
      const scripted =
        typeof script.settle === 'function'
          ? script.settle(observation, ports.settlements.length)
          : script.settle;
      if (scripted instanceof Error) throw scripted;
      const result = scripted ?? (observation.sent ? COMPAT : NOT_SENT);
      if (observation.quantity.state === 'known')
        record.quantity += observation.quantity.value;
      if (
        observation.stop !== undefined ||
        (observation.quantity.state !== 'known' && observation.sent) ||
        result.kind === 'unresolved' ||
        result.kind === 'ack-unknown' ||
        result.kind === 'settled-held' ||
        (observation.authorized && result.kind === 'not-sent')
      )
        record.sticky ??= observation.stop ?? 'settlement';
      if (result.kind !== 'ack-unknown') record.inFlight = undefined;
      return result;
    },
    async invokeNative(request, context) {
      ports.events.push(`native:${context.attempt.logicalOrdinal}`);
      ports.invocations.push({ request, context });
      const next =
        script.native?.[ports.invocations.length - 1] ??
        script.nativeDefault ??
        stop();
      return typeof next === 'function' ? next(request, context) : next;
    },
    async closeTask(reason) {
      ports.events.push(`close:${reason}`);
      if (key(record.executor) !== mine) return 'conflict';
      record.closed = true;
      return script.close ?? 'closed';
    },
  };
  return ports;
}

const text = (t) => ({
  kind: 'ok',
  finishReason: 'stop',
  toolCalls: [],
  content: [{ type: 'text', text: t }],
  responseMessages: [
    { role: 'assistant', content: [{ type: 'text', text: t }] },
  ],
  quantity: known(5),
  cost: ABSENT,
  cleanup: 'confirmed',
});
const stop = (t = 'hi') => text(t);
const call = (id, name = 'read', input = { id: 'a' }) => ({
  toolCallId: id,
  toolName: name,
  input,
});
function proposal(calls = [call('c1')], extra = {}) {
  return {
    kind: 'ok',
    finishReason: 'tool-calls',
    toolCalls: calls,
    content: calls.map((c) => ({ type: 'tool-call', ...c })),
    responseMessages: [
      {
        role: 'assistant',
        content: calls.map((c) => ({ type: 'tool-call', ...c })),
      },
    ],
    quantity: known(5),
    cost: ABSENT,
    cleanup: 'confirmed',
    ...extra,
  };
}

let seq = 0;
const req = (clock, over = {}) => ({
  operationRef: 'op-1',
  stepId: `s${seq}`,
  logicalAttemptId: `a${++seq}`,
  instructions: 'be brief',
  messages: [{ role: 'user', content: 'x' }],
  exposure: ['read'],
  finalOnly: false,
  terminal: 'text',
  remaining: {
    deadlineAt: clock.start + 10_000,
    inputTokens: 1,
    outputTokens: 1,
  },
  ...over,
});

function setup(script = {}, policyOver = {}, executor = EXEC) {
  const clock = makeClock();
  const policy = policyFor(clock, policyOver);
  const record = makeRecord(clock, policy, EXEC);
  const ports = makePorts(clock, record, script, executor);
  const ctl = new AbortController();
  const step = (over = {}, ...rest) =>
    stepOperation(
      'op-1',
      rest.length > 0 ? rest[0] : executor,
      req(clock, over),
      ports,
      ctl.signal,
    );
  return { clock, policy, record, ports, ctl, step };
}

// ---------------------------------------------------------------- classification

test('tool-calls with valid unique calls become proposals carrying the native responseMessages', async () => {
  const native = proposal([call('c1'), call('c2', 'read', { id: 'b' })]);
  const { step, ports } = setup({ native: [native] });
  const out = await step();
  assert.equal(out.kind, 'proposals');
  assert.deepEqual(
    out.calls.map((c) => c.toolCallId),
    ['c1', 'c2'],
  );
  assert.equal(out.responseMessages, native.responseMessages);
  assert.equal(ports.invocations.length, 1);
  assert.equal(ports.invocations[0].request.toolChoice, 'auto');
  assert.deepEqual(Object.keys(ports.invocations[0].request.tools), ['read']);
});

test('stop with no calls becomes an answer (text, then structured object)', async () => {
  const a = setup({ native: [text('hello')] });
  const out = await a.step();
  assert.equal(out.kind, 'answer');
  assert.equal(out.text, 'hello');
  const obj = {
    ...text('ignored'),
    content: [],
    responseMessages: [{ role: 'assistant', content: [] }],
    object: { a: 1 },
  };
  const b = setup({ native: [obj] });
  const o = await b.step({ finalOnly: true, terminal: 'object' });
  assert.equal(o.kind, 'answer');
  assert.deepEqual(o.object, { a: 1 });
  assert.deepEqual(b.ports.invocations[0].request.output, { spec: 'object' });
  assert.equal('tools' in b.ports.invocations[0].request, false);
  assert.equal(b.ports.invocations[0].request.toolChoice, 'none');
  const c = setup({ native: [{ ...obj, object: undefined }] });
  const bad = await c.step({ finalOnly: true, terminal: 'object' });
  assert.deepEqual(bad, { kind: 'failed', code: 'object-missing' });
});

const rejects = {
  'zero calls': [
    {
      ...proposal([call('c1')]),
      toolCalls: [],
      content: [],
      responseMessages: [{ role: 'assistant', content: [] }],
    },
    'no-tool-calls',
  ],
  'duplicate ids': [proposal([call('c1'), call('c1')]), 'duplicate-call-id'],
  'unknown name': [proposal([call('c1', 'nope')]), 'unknown-tool'],
  'name not exposed': [proposal([call('c1', 'write')]), 'unknown-tool'],
  'invalid input flag': [
    proposal([{ ...call('c1'), invalid: true }]),
    'invalid-input',
  ],
  'non-json input': [
    proposal([call('c1', 'read', { f: () => 1 })]),
    'invalid-input',
  ],
  'dynamic call': [
    proposal([{ ...call('c1'), dynamic: true }]),
    'invalid-input',
  ],
  'provider-executed call': [
    proposal([{ ...call('c1'), providerExecuted: true }]),
    'provider-executed',
  ],
  'provider-executed part': [
    proposal([call('c1')], {
      content: [{ type: 'tool-call', providerExecuted: true }],
    }),
    'provider-executed',
  ],
  'approval part': [
    proposal([call('c1')], { content: [{ type: 'tool-approval-request' }] }),
    'unsupported-content',
  ],
  'result part': [
    proposal([call('c1')], { content: [{ type: 'tool-result' }] }),
    'unsupported-content',
  ],
  'result message': [
    proposal([call('c1')], {
      responseMessages: [
        {
          role: 'assistant',
          content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read' }],
        },
        { role: 'tool', content: [] },
      ],
    }),
    'unsupported-response',
  ],
  'id mismatch': [
    proposal([call('c1')], {
      responseMessages: [
        {
          role: 'assistant',
          content: [{ type: 'tool-call', toolCallId: 'zz', toolName: 'read' }],
        },
      ],
    }),
    'response-mismatch',
  ],
  'length finish': [
    { ...text('x'), finishReason: 'length' },
    'unexpected-finish',
  ],
  'content-filter finish': [
    { ...text('x'), finishReason: 'content-filter' },
    'unexpected-finish',
  ],
  'other finish': [
    { ...text('x'), finishReason: 'other' },
    'unexpected-finish',
  ],
  'calls on stop': [{ ...text('x'), toolCalls: [call('c1')] }, 'calls-on-stop'],
  'empty answer': [text(''), 'empty-answer'],
};
for (const [name, [native, code]] of Object.entries(rejects)) {
  test(`rejected: ${name}`, async () => {
    const { step, ports, record } = setup({ native: [native] });
    const out = await step();
    assert.deepEqual(out, { kind: 'failed', code });
    assert.equal(ports.invocations.length, 1, 'no regeneration');
    assert.equal(ports.settlements.length, 1, 'settled even though rejected');
    assert.equal(
      record.sticky,
      undefined,
      'a rejected output alone is not a sticky stop',
    );
  });
}

// ---------------------------------------------------------------- provider continuation state

const MARK = () => ({ openrouter: { reasoning_details: [] } });
function marked(callOpts = {}, contentMeta = MARK(), extra = {}) {
  const base = proposal([call('c1')], extra);
  base.content = [
    {
      type: 'tool-call',
      ...call('c1'),
      ...(contentMeta === null ? {} : { providerMetadata: contentMeta }),
    },
  ];
  base.responseMessages = [
    {
      role: 'assistant',
      content: [{ type: 'tool-call', ...call('c1'), ...callOpts }],
    },
  ];
  return { ...base, ...extra };
}
const throwingOptions = () => {
  const part = { type: 'tool-call', ...call('c1') };
  Object.defineProperty(part, 'providerOptions', {
    enumerable: true,
    get() {
      throw new Error('getter');
    },
  });
  return marked({}, MARK(), {
    responseMessages: [{ role: 'assistant', content: [part] }],
  });
};
const withMessages = (messages) => ({
  ...proposal([call('c1')]),
  responseMessages: messages,
});
const callPart = { type: 'tool-call', ...call('c1') };

test('continuation: the exact empty marker with native corroboration is accepted by identity', async () => {
  for (const key of ['providerOptions', 'providerMetadata']) {
    const native = marked({ [key]: MARK() });
    const { step } = setup({ native: [native] });
    const out = await step();
    assert.equal(out.kind, 'proposals');
    assert.equal(out.responseMessages, native.responseMessages);
  }
});

test('continuation: an absent marker is still accepted', async () => {
  const { step } = setup({ native: [proposal([call('c1')])] });
  assert.equal((await step()).kind, 'proposals');
});

const contRejects = {
  'other provider key': marked({
    providerOptions: { anthropic: { reasoning_details: [] } },
  }),
  'extra key provider order': marked({
    providerOptions: {
      openrouter: { reasoning_details: [], provider: { order: ['x'] } },
    },
  }),
  'extra top-level key': marked({ providerOptions: { ...MARK(), other: {} } }),
  'nonempty reasoning_details': marked(
    { providerOptions: { openrouter: { reasoning_details: [{ type: 'x' }] } } },
    { openrouter: { reasoning_details: [{ type: 'x' }] } },
  ),
  'non-array reasoning_details': marked({
    providerOptions: { openrouter: { reasoning_details: {} } },
  }),
  'marker with no native content corroboration': marked(
    { providerOptions: MARK() },
    null,
  ),
  'corroboration with a different shape': marked(
    { providerOptions: MARK() },
    {
      openrouter: { reasoning_details: [], annotations: [] },
    },
  ),
  'options on a text part': withMessages([
    {
      role: 'assistant',
      content: [{ type: 'text', text: 'a', providerOptions: MARK() }, callPart],
    },
  ]),
  'message-level options': withMessages([
    { role: 'assistant', providerOptions: MARK(), content: [callPart] },
  ]),
  'a reasoning part': withMessages([
    {
      role: 'assistant',
      content: [{ type: 'reasoning', text: 'r' }, callPart],
    },
  ]),
  'a file part': withMessages([
    { role: 'assistant', content: [{ type: 'file', data: 'x' }, callPart] },
  ]),
  'getter-throwing providerOptions': throwingOptions(),
};
for (const [name, native] of Object.entries(contRejects)) {
  test(`continuation rejected: ${name}`, async () => {
    const { step, ports, record } = setup({ native: [native] });
    const out = await step();
    assert.deepEqual(out, {
      kind: 'failed',
      code: 'unsupported-continuation-state',
    });
    assert.equal(ports.invocations.length, 1, 'no second send');
    assert.equal(ports.settlements.length, 1, 'settled once before the return');
    assert.equal(record.sticky, undefined);
  });
}

test('continuation rejected: marker with nonempty details on an answer message; quantity still settled', async () => {
  const native = {
    ...text('hello'),
    responseMessages: [
      {
        role: 'assistant',
        content: [
          {
            type: 'text',
            text: 'hello',
            providerOptions: {
              openrouter: { reasoning_details: [{ type: 'x' }] },
            },
          },
        ],
      },
    ],
  };
  const { step, ports } = setup({ native: [native] });
  assert.deepEqual(await step(), {
    kind: 'failed',
    code: 'unsupported-continuation-state',
  });
  assert.equal(ports.settlements.length, 1);
  assert.deepEqual(ports.settlements[0].observation.quantity, known(5));
});

test('finalOnly with a proposal is refused with no regeneration', async () => {
  const { step, ports } = setup({ native: [proposal()] });
  const out = await step({ finalOnly: true });
  assert.deepEqual(out, { kind: 'refused', code: 'final-only-proposal' });
  assert.equal(ports.invocations.length, 1);
  assert.equal(ports.settlements.length, 1);
});

// ---------------------------------------------------------------- caps and ordinals

test('caps never reset across steps and ordinals are monotonic', async () => {
  const { step, ports } = setup(
    {},
    { maxLogicalAttempts: 2, maxPhysicalOrdinals: 2 },
  );
  assert.equal((await step()).kind, 'answer');
  assert.equal((await step()).kind, 'answer');
  assert.deepEqual(await step(), { kind: 'refused', code: 'bind-limit' });
  assert.deepEqual(
    ports.invocations.map((i) => [
      i.context.attempt.logicalOrdinal,
      i.context.attempt.physicalOrdinal,
    ]),
    [
      [1, 1],
      [2, 2],
    ],
  );
  assert.equal(ports.invocations.length, 2);
});

test('the quantity cap uses the recorded cumulative quantity and never disables', async () => {
  const { step, ports, record } = setup(
    {},
    { quantityCeiling: 12, quantityPerAttempt: 10 },
  );
  assert.equal((await step()).kind, 'answer');
  assert.equal(record.quantity, 5);
  assert.deepEqual(await step(), { kind: 'refused', code: 'bind-limit' });
  assert.equal(ports.invocations.length, 1);
});

test('a lane-side cap check from the returned record refuses with a not-sent settlement', async () => {
  const { clock, record, ports } = setup();
  const lax = {
    ...makePorts(clock, record),
    bindStep: async () => ({
      kind: 'bound',
      policy: policyFor(clock, { maxLogicalAttempts: 1 }),
      logicalOrdinal: 2,
      physicalOrdinal: 2,
      quantity: 0,
      lease: `lease:2:${key(EXEC)}`,
    }),
  };
  const out = await stepOperation(
    'op-1',
    EXEC,
    req(clock),
    lax,
    new AbortController().signal,
  );
  assert.deepEqual(out, { kind: 'refused', code: 'logical-cap' });
  assert.equal(lax.invocations.length, 0);
  assert.equal(lax.settlements.length, 1);
  assert.equal(lax.settlements[0].observation.sent, false);
  void ports;
});

test('an overrun of the ceiling after a send is refused and sticky', async () => {
  const { step, record } = setup({
    native: [{ ...text('x'), quantity: known(101) }],
  });
  assert.deepEqual(await step(), { kind: 'refused', code: 'quantity-overrun' });
  assert.equal(record.sticky, 'quantity-overrun');
});

// ---------------------------------------------------------------- cancellation

test('abort before the step makes no port call at all', async () => {
  const { step, ports, ctl } = setup();
  ctl.abort();
  assert.deepEqual(await step(), { kind: 'cancelled', code: 'caller-abort' });
  assert.deepEqual(ports.events, []);
});

test('abort after reserve and before authorize: no send, settled not-sent', async () => {
  const s = setup({ onReserve: () => s.ctl.abort() });
  assert.deepEqual(await s.step(), { kind: 'cancelled', code: 'caller-abort' });
  assert.equal(s.ports.invocations.length, 0);
  assert.equal(s.ports.settlements[0].observation.sent, false);
});

test('abort after authorize and before send: unknown with sticky stop (unreleased exposure)', async () => {
  const s = setup({ onAuthorize: () => s.ctl.abort() });
  assert.deepEqual(await s.step(), {
    kind: 'unknown',
    code: 'authorization-unreleased',
  });
  assert.equal(s.ports.invocations.length, 0);
  assert.equal(s.record.sticky, 'authorization-unreleased');
});

test('abort during the send gives cancelled with the settlement from the port', async () => {
  const s = setup({
    native: [
      (request) =>
        new Promise((resolve) =>
          request.abortSignal.addEventListener(
            'abort',
            () => resolve(text('late')),
            { once: true },
          ),
        ),
    ],
  });
  const p = s.step();
  await tick();
  s.ctl.abort();
  assert.deepEqual(await p, { kind: 'cancelled', code: 'caller-abort' });
  assert.equal(s.ports.settlements[0].observation.result, 'interrupted');
  assert.equal(s.ports.settlements[0].observation.quantity.state, 'known');
  assert.equal(s.ports.invocations.length, 1);
});

test('cancelled settles unresolved when the port reports an unresolved disposition', async () => {
  const s = setup({
    settle: { kind: 'unresolved', reason: 'possibly-dispatched' },
    native: [
      (request) =>
        new Promise((r) =>
          request.abortSignal.addEventListener('abort', () => r(text('x'))),
        ),
    ],
  });
  const p = s.step();
  await tick();
  s.ctl.abort();
  assert.deepEqual(await p, { kind: 'unknown', code: 'possibly-dispatched' });
});

// ---------------------------------------------------------------- reserve and authorize

test('reserve denied and authorize denied release the attempt and never send', async () => {
  const a = setup({ reserve: 'denied' });
  assert.deepEqual(await a.step(), {
    kind: 'refused',
    code: 'reservation-denied',
  });
  assert.equal(a.ports.invocations.length, 0);
  assert.equal(a.ports.settlements[0].observation.sent, false);
  const b = setup({ authorize: 'denied' });
  assert.deepEqual(await b.step(), {
    kind: 'refused',
    code: 'authorization-denied',
  });
  assert.equal(b.ports.invocations.length, 0);
});

test('reserve unknown and authorize unknown stay unresolved with no send and block the next step', async () => {
  const a = setup({ reserve: 'unknown' });
  assert.deepEqual(await a.step(), {
    kind: 'unknown',
    code: 'reserve-unknown',
  });
  assert.equal(
    a.ports.events.some((e) => e.startsWith('authorize')),
    false,
  );
  assert.deepEqual(await a.step(), { kind: 'refused', code: 'bind-in-flight' });
  const b = setup({ authorize: 'unknown' });
  assert.deepEqual(await b.step(), {
    kind: 'unknown',
    code: 'authorization-unknown',
  });
  assert.equal(b.ports.invocations.length, 0);
});

// ---------------------------------------------------------------- sticky and close

test('an unresolved settlement is unknown and sticky; the next call refuses without a send', async () => {
  const s = setup({ settle: { kind: 'unresolved', reason: 'commit-unknown' } });
  assert.deepEqual(await s.step(), { kind: 'unknown', code: 'commit-unknown' });
  assert.deepEqual(await s.step(), {
    kind: 'refused',
    code: 'bind-sticky-stop',
  });
  assert.equal(s.ports.invocations.length, 1);
});

test('a held settlement is a failure and sticky', async () => {
  const s = setup({ settle: { kind: 'settled-held', reason: 'overrun' } });
  assert.deepEqual(await s.step(), { kind: 'failed', code: 'settled-held' });
  assert.deepEqual(await s.step(), {
    kind: 'refused',
    code: 'bind-sticky-stop',
  });
});

test('owner close runs once; a second close is refused; a closed lane refuses steps', async () => {
  const clock = makeClock();
  const policy = policyFor(clock);
  const record = makeRecord(clock, policy);
  const ports = makePorts(clock, record);
  const lane = await openProposalLane(
    'task-1',
    policy,
    ports,
    EXEC,
    new AbortController().signal,
  );
  assert.equal(lane.kind, 'owner');
  assert.equal(lane.operationId, 'op-1');
  assert.equal(
    (await lane.step({ ...req(clock), logicalAttemptId: undefined })).kind,
    'answer',
  );
  assert.equal(await lane.close(), 'closed');
  assert.equal(await lane.close(), 'refused');
  assert.equal(ports.events.filter((e) => e.startsWith('close')).length, 1);
  const before = ports.invocations.length;
  assert.deepEqual(await lane.step(req(clock)), {
    kind: 'refused',
    code: 'owner-closed',
  });
  assert.equal(ports.invocations.length, before);
});

test('close retries once on unknown', async () => {
  const clock = makeClock();
  const policy = policyFor(clock);
  const ports = makePorts(clock, makeRecord(clock, policy), {
    close: 'unknown',
  });
  const lane = await openProposalLane(
    't',
    policy,
    ports,
    EXEC,
    new AbortController().signal,
  );
  assert.equal(await lane.close(), 'unknown');
  assert.equal(ports.events.filter((e) => e.startsWith('close')).length, 2);
});

// ---------------------------------------------------------------- open

test('only opened yields an owner; other results are observation-only or denied', async () => {
  const cases = [
    [{ kind: 'existing', operationId: 'o9' }, 'observation-only', 'existing'],
    [{ kind: 'open-conflict' }, 'observation-only', 'open-conflict'],
    [{ kind: 'open-unconfirmed' }, 'observation-only', 'open-unconfirmed'],
    [
      { kind: 'denied', noEffect: false },
      'observation-only',
      'observation-unavailable',
    ],
    [{ kind: 'denied', noEffect: true }, 'terminal', undefined],
  ];
  for (const [open, kind, reason] of cases) {
    const clock = makeClock();
    const policy = policyFor(clock);
    const ports = makePorts(clock, makeRecord(clock, policy), { open });
    const out = await openProposalLane(
      't',
      policy,
      ports,
      EXEC,
      new AbortController().signal,
    );
    assert.equal(out.kind, kind);
    assert.equal('step' in out, false);
    assert.equal('close' in out, false);
    if (reason !== undefined) assert.equal(out.reason, reason);
    assert.equal(
      ports.events.some((e) => e.startsWith('close') || e.startsWith('bind')),
      false,
    );
  }
  const clock = makeClock();
  const policy = policyFor(clock);
  const ports = makePorts(clock, makeRecord(clock, policy), {
    open: { kind: 'existing', operationId: 'o9' },
  });
  const out = await openProposalLane(
    't',
    policy,
    ports,
    EXEC,
    new AbortController().signal,
  );
  assert.equal(out.operationId, 'o9');
  assert.equal(out.status, 'running');
});

test('(5) abort before open is observation-only with no step and no port call', async () => {
  const clock = makeClock();
  const policy = policyFor(clock);
  const ports = makePorts(clock, makeRecord(clock, policy));
  const ctl = new AbortController();
  ctl.abort();
  const out = await openProposalLane('t', policy, ports, EXEC, ctl.signal);
  assert.deepEqual(out, {
    kind: 'observation-only',
    taskId: 't',
    reason: 'observation-unavailable',
  });
  assert.deepEqual(ports.events, []);
  assert.equal(ports.invocations.length, 0);
});

test('an incomplete executor tuple is rejected with zero port calls (open and step)', async () => {
  const bad = [
    undefined,
    {},
    { namespace: 'ns', workflowId: 'wf' },
    { namespace: 'ns', workflowId: '', runId: 'r' },
    { workflowId: 'wf', runId: 'r' },
  ];
  for (const exec of bad) {
    const s = setup();
    const out = await s.step({}, exec);
    assert.deepEqual(out, { kind: 'refused', code: 'executor-incomplete' });
    assert.deepEqual(s.ports.events, []);
    const open = await openProposalLane(
      't',
      s.policy,
      s.ports,
      exec,
      s.ctl.signal,
    );
    assert.equal(open.kind, 'terminal');
    assert.equal(open.code, 'executor-incomplete');
    assert.deepEqual(s.ports.events, []);
  }
});

// ---------------------------------------------------------------- LLM acceptance conditions

test('(1) transient after authorized with not-sent: one send, unknown, sticky, no second send', async () => {
  const s = setup({
    native: [
      {
        kind: 'error',
        transient: true,
        quantity: known(0),
        cost: ABSENT,
        cleanup: 'confirmed',
      },
    ],
    settle: NOT_SENT,
  });
  assert.deepEqual(await s.step(), {
    kind: 'unknown',
    code: 'authorization-unreleased',
  });
  assert.equal(s.ports.invocations.length, 1);
  assert.equal(s.ports.events.filter((e) => e.startsWith('reserve')).length, 1);
  assert.deepEqual(await s.step(), {
    kind: 'refused',
    code: 'bind-sticky-stop',
  });
  assert.equal(s.ports.invocations.length, 1);
});

test('a transient with a compatible settlement is failed transient with no resend', async () => {
  const s = setup({
    native: [
      {
        kind: 'error',
        transient: true,
        quantity: known(1),
        cost: ABSENT,
        cleanup: 'confirmed',
      },
    ],
  });
  assert.deepEqual(await s.step(), { kind: 'failed', code: 'transient' });
  assert.equal(s.ports.invocations.length, 1);
});

const badQuantities = {
  NaN: known(Number.NaN),
  Infinity: known(Infinity),
  negative: known(-1),
  fractional: known(1.5),
  unsafe: known(2 ** 60),
  absent: ABSENT,
  unresolved: { state: 'unresolved' },
  malformed: undefined,
};
for (const [name, quantity] of Object.entries(badQuantities)) {
  test(`(2)/(6) quantity ${name}: settled first, unknown, sticky, cap not disabled, next step refused`, async () => {
    const s = setup({ native: [{ ...text('ok'), quantity }] });
    const p = s.step();
    const out = await p;
    assert.deepEqual(out, { kind: 'unknown', code: 'quantity-invalid' });
    assert.equal(s.ports.settlements.length, 1);
    const sent = s.ports.settlements[0].observation.quantity;
    assert.equal(sent.state, name === 'absent' ? 'absent' : 'unresolved');
    assert.equal(s.record.quantity, 0, 'never counted as zero or NaN');
    assert.equal(s.record.sticky, 'quantity-invalid');
    assert.deepEqual(await s.step(), {
      kind: 'refused',
      code: 'bind-sticky-stop',
    });
    assert.equal(s.ports.invocations.length, 1);
  });
}

test('(6) settleAttempt completes before an output failure or a quantity failure is returned', async () => {
  for (const native of [
    proposal([call('c1'), call('c1')]),
    { ...text('x'), quantity: known(Number.NaN) },
  ]) {
    const order = [];
    const gate = {};
    const open = new Promise((r) => (gate.release = r));
    const s = setup({
      native: [native],
      onSettle: async () => {
        order.push('settle:start');
        await open;
        order.push('settle:end');
      },
    });
    const p = s.step().then((r) => {
      order.push('returned');
      return r;
    });
    await tick();
    await tick();
    assert.deepEqual(order, ['settle:start'], 'not returned while settling');
    gate.release();
    const out = await p;
    assert.deepEqual(order, ['settle:start', 'settle:end', 'returned']);
    assert.equal(out.kind === 'failed' || out.kind === 'unknown', true);
    assert.equal(s.ports.settlements.length, 1);
  }
});

test('(7) known, absent and unresolved quantity and cost reach the port unchanged', async () => {
  const cases = [
    [known(7), { state: 'known', value: '1.25' }],
    [ABSENT, ABSENT],
    [{ state: 'unresolved' }, { state: 'unresolved' }],
  ];
  for (const [quantity, cost] of cases) {
    const s = setup({ native: [{ ...text('x'), quantity, cost }] });
    await s.step();
    const o = s.ports.settlements[0].observation;
    assert.deepEqual(o.quantity, quantity);
    assert.deepEqual(o.cost, cost);
    assert.equal(o.sent, true);
    assert.equal(o.authorized, true);
  }
});

test('(8) ack-unknown gives unknown, sticky, no further send', async () => {
  const s = setup({ settle: { kind: 'ack-unknown' } });
  assert.deepEqual(await s.step(), {
    kind: 'unknown',
    code: 'settlement-ack-unknown',
  });
  assert.deepEqual(await s.step(), {
    kind: 'refused',
    code: 'bind-sticky-stop',
  });
  assert.equal(s.ports.invocations.length, 1);
  const t = setup({ settle: new Error('boom') });
  assert.deepEqual(await t.step(), {
    kind: 'unknown',
    code: 'settlement-ack-unknown',
  });
});

test('an observed result with a not-sent settlement is contradictory evidence', async () => {
  const s = setup({ settle: NOT_SENT });
  assert.deepEqual(await s.step(), {
    kind: 'unknown',
    code: 'contradictory-evidence',
  });
});

// ---------------------------------------------------------------- hung native call

test('a native call that ignores abort is unknown, sticky and settled with unresolved quantity', async () => {
  const s = setup({ native: [() => new Promise(() => undefined)] });
  const p = s.step();
  await tick();
  await s.clock.advance(5_000);
  await s.clock.advance(2_000);
  assert.deepEqual(await p, { kind: 'unknown', code: 'native-hung' });
  const o = s.ports.settlements[0].observation;
  assert.equal(o.quantity.state, 'unresolved');
  assert.equal(o.cleanup, 'unconfirmed');
  assert.equal(s.record.sticky, 'attempt-timeout');
  assert.deepEqual(await s.step(), {
    kind: 'refused',
    code: 'bind-sticky-stop',
  });
  assert.equal(s.ports.invocations.length, 1);
});

test('the race budget is min(attempt cap, remaining deadline) on the injected clock', async () => {
  const clock = makeClock();
  const policy = policyFor(clock, {
    attemptCapMs: 9_000,
    deadlineAt: clock.start + 3_000,
  });
  const record = makeRecord(clock, policy);
  const ports = makePorts(clock, record, {
    native: [() => new Promise(() => undefined)],
  });
  const p = stepOperation(
    'op-1',
    EXEC,
    req(clock),
    ports,
    new AbortController().signal,
  );
  await tick();
  assert.equal(ports.invocations[0].context.budgetMs, 2_900);
  await clock.advance(2_900);
  await clock.advance(2_000);
  assert.deepEqual(await p, { kind: 'unknown', code: 'native-hung' });
  assert.equal(record.sticky, 'deadline-exhausted');
});

test('a call that honors abort after the timeout is failed attempt-timeout and sticky', async () => {
  const s = setup({
    native: [
      (request) =>
        new Promise((resolve) =>
          request.abortSignal.addEventListener(
            'abort',
            () => resolve(text('late')),
            { once: true },
          ),
        ),
    ],
  });
  const p = s.step();
  await tick();
  await s.clock.advance(5_000);
  assert.deepEqual(await p, { kind: 'failed', code: 'attempt-timeout' });
  assert.equal(s.record.sticky, 'attempt-timeout');
});

test('unconfirmed cleanup and a throwing native call are unknown and sticky', async () => {
  const a = setup({ native: [{ ...text('x'), cleanup: 'unconfirmed' }] });
  assert.deepEqual(await a.step(), {
    kind: 'unknown',
    code: 'cleanup-unconfirmed',
  });
  assert.equal(a.record.sticky, 'cleanup-unconfirmed');
  const b = setup({ native: [() => Promise.reject(new Error('x'))] });
  assert.deepEqual(await b.step(), { kind: 'unknown', code: 'native-threw' });
  assert.equal(b.ports.settlements[0].observation.quantity.state, 'unresolved');
  assert.equal(b.record.sticky, 'cleanup-unconfirmed');
});

// ---------------------------------------------------------------- port contract and concurrency

test('two concurrent steps on one record: one native call and one ordinal', async () => {
  const gate = {};
  const open = new Promise((r) => (gate.release = r));
  const s = setup({ native: [async () => (await open, text('a'))] });
  const first = s.step({ logicalAttemptId: 'x1' });
  const second = s.step({ logicalAttemptId: 'x2' });
  await tick();
  gate.release();
  const results = await Promise.all([first, second]);
  assert.deepEqual(results.map((r) => r.kind).sort(), ['answer', 'refused']);
  assert.equal(
    results.find((r) => r.kind === 'refused').code,
    'bind-in-flight',
  );
  assert.equal(s.ports.invocations.length, 1);
  assert.equal(s.record.nextLogical, 2);
  assert.equal(s.record.nextPhysical, 2);
});

test('the same logicalAttemptId twice is one send', async () => {
  const s = setup();
  assert.equal((await s.step({ logicalAttemptId: 'same' })).kind, 'answer');
  assert.deepEqual(await s.step({ logicalAttemptId: 'same' }), {
    kind: 'refused',
    code: 'bind-duplicate',
  });
  assert.equal(s.ports.invocations.length, 1);
});

test('a re-delivered authorized or uncertain attempt sends nothing', async () => {
  const s = setup({ settle: { kind: 'ack-unknown' } });
  await s.step({ logicalAttemptId: 'lost' });
  assert.deepEqual(await s.step({ logicalAttemptId: 'lost' }), {
    kind: 'refused',
    code: 'bind-duplicate',
  });
  assert.equal(s.ports.invocations.length, 1);
  // Crash after authorize, before settlement: a new attempt id still cannot bind.
  const crashed = setup();
  crashed.record.inFlight = 'lost-in-crash';
  crashed.record.authorized.add('lost-in-crash');
  assert.deepEqual(await crashed.step(), {
    kind: 'refused',
    code: 'bind-in-flight',
  });
  assert.equal(crashed.ports.invocations.length, 0);
  // authorizeDispatch is one-use even when the lane is driven twice with the same ref.
  const refs = crashed.ports;
  const attempt = {
    taskId: 'op-1',
    logicalAttemptId: 'lost-in-crash',
    logicalOrdinal: 1,
    physicalOrdinal: 1,
    lease: `lease:1:${key(EXEC)}`,
  };
  assert.equal(await refs.authorizeDispatch(attempt), 'denied');
});

test('a fresh lane and closures over the same record keep ordinals, caps, deadline and sticky stop', async () => {
  const clock = makeClock();
  const policy = policyFor(clock, {
    maxLogicalAttempts: 3,
    maxPhysicalOrdinals: 3,
  });
  const record = makeRecord(clock, policy);
  const run = async (script, over) => {
    const ports = makePorts(clock, record, script);
    const lane = await openProposalLane(
      't',
      policy,
      ports,
      EXEC,
      new AbortController().signal,
    );
    const out = await lane.step({
      ...req(clock),
      ...over,
      logicalAttemptId: over.logicalAttemptId,
    });
    return { ports, out };
  };
  const a = await run({}, { logicalAttemptId: 'l1' });
  const b = await run({}, { logicalAttemptId: 'l2' });
  assert.deepEqual(
    [a, b].map((r) => r.ports.invocations[0].context.attempt.logicalOrdinal),
    [1, 2],
  );
  assert.equal(record.quantity, 10);
  const c = await run(
    { settle: { kind: 'unresolved', reason: 'commit-unknown' } },
    { logicalAttemptId: 'l3' },
  );
  assert.equal(c.out.kind, 'unknown');
  const d = await run({}, { logicalAttemptId: 'l4' });
  assert.deepEqual(d.out, { kind: 'refused', code: 'bind-sticky-stop' });
  assert.equal(d.ports.invocations.length, 0);
});

test('the recorded policy and deadline govern, whatever the request hints', async () => {
  const clock = makeClock();
  const recorded = policyFor(clock, {
    attemptCapMs: 1_000,
    deadlineAt: clock.start + 2_000,
  });
  const record = makeRecord(clock, recorded);
  const ports = makePorts(clock, record);
  const out = await stepOperation(
    'op-1',
    EXEC,
    req(clock, {
      remaining: {
        deadlineAt: clock.start + 900_000,
        inputTokens: 1,
        outputTokens: 1,
      },
    }),
    ports,
    new AbortController().signal,
  );
  assert.equal(out.kind, 'answer');
  assert.equal(ports.invocations[0].context.budgetMs, 1_000);
  // A shorter remaining hint is only a lower bound and may shorten the deadline.
  const short = await stepOperation(
    'op-1',
    EXEC,
    req(clock, {
      remaining: {
        deadlineAt: clock.start + 50,
        inputTokens: 1,
        outputTokens: 1,
      },
    }),
    ports,
    new AbortController().signal,
  );
  assert.deepEqual(short, { kind: 'refused', code: 'deadline-exhausted' });
  assert.equal(ports.invocations.length, 1);
  // Cap from the record.
  const r2 = makeRecord(clock, policyFor(clock, { maxLogicalAttempts: 1 }));
  const p2 = makePorts(clock, r2);
  await stepOperation(
    'op-1',
    EXEC,
    req(clock),
    p2,
    new AbortController().signal,
  );
  assert.deepEqual(
    await stepOperation(
      'op-1',
      EXEC,
      req(clock),
      p2,
      new AbortController().signal,
    ),
    { kind: 'refused', code: 'bind-limit' },
  );
});

test('a non-bound executor is refused on bind, reserve, authorize, settle and close', async () => {
  const other = { namespace: 'ns', workflowId: 'wf', runId: 'run-2' };
  const s = setup({}, {}, other);
  // The port set is closed over executor "other"; the record is bound to EXEC.
  assert.deepEqual(await s.step({}, other), {
    kind: 'refused',
    code: 'bind-executor',
  });
  assert.equal(s.ports.invocations.length, 0);
  const attempt = {
    taskId: 'op-1',
    logicalAttemptId: 'z',
    logicalOrdinal: 1,
    physicalOrdinal: 1,
    lease: `lease:1:${key(other)}`,
  };
  assert.equal(await s.ports.reserveAttempt(attempt), 'denied');
  assert.equal(await s.ports.authorizeDispatch(attempt), 'denied');
  assert.deepEqual(
    await s.ports.settleAttempt(attempt, {
      sent: false,
      authorized: false,
      result: 'not-sent',
      code: 'x',
      quantity: ABSENT,
      cost: ABSENT,
      cleanup: 'confirmed',
    }),
    { kind: 'ack-unknown' },
  );
  assert.equal(await s.ports.closeTask('x'), 'conflict');
  assert.equal(s.record.closed, false);
  // Run, Workflow and absent-field variants through the bound port set are refused with no native call.
  const bound = setup();
  for (const exec of [
    { ...EXEC, runId: 'run-9' },
    { ...EXEC, workflowId: 'wf-other' },
    { ...EXEC, namespace: 'other-ns' },
    { namespace: 'ns', workflowId: 'wf' },
  ]) {
    const out = await bound.step({}, exec);
    assert.equal(out.kind, 'refused');
  }
  assert.equal(bound.ports.invocations.length, 0);
  assert.equal((await bound.step({}, EXEC)).kind, 'answer');
});

test('stepOperation shares caps with the lexical entry and refuses after close', async () => {
  const clock = makeClock();
  const policy = policyFor(clock, {
    maxLogicalAttempts: 2,
    maxPhysicalOrdinals: 2,
  });
  const record = makeRecord(clock, policy);
  const ports = makePorts(clock, record);
  const lane = await openProposalLane(
    't',
    policy,
    ports,
    EXEC,
    new AbortController().signal,
  );
  assert.equal(
    (await lane.step({ ...req(clock), logicalAttemptId: 'lex-1' })).kind,
    'answer',
  );
  const durable = await stepOperation(
    'op-1',
    EXEC,
    req(clock),
    ports,
    new AbortController().signal,
  );
  assert.equal(durable.kind, 'answer');
  assert.equal(ports.invocations[1].context.attempt.logicalOrdinal, 2);
  assert.deepEqual(
    await lane.step({ ...req(clock), logicalAttemptId: 'lex-3' }),
    { kind: 'refused', code: 'bind-limit' },
  );
  assert.equal(await lane.close(), 'closed');
  assert.deepEqual(
    await stepOperation(
      'op-1',
      EXEC,
      req(clock),
      ports,
      new AbortController().signal,
    ),
    { kind: 'refused', code: 'bind-closed' },
  );
  assert.equal(ports.invocations.length, 2);
});

test('request validation refuses locally with zero port calls', async () => {
  const s = setup();
  assert.deepEqual(await s.step({ exposure: ['nope'] }), {
    kind: 'refused',
    code: 'exposure-unknown',
  });
  assert.deepEqual(await s.step({ logicalAttemptId: '' }), {
    kind: 'refused',
    code: 'request-invalid',
  });
  assert.deepEqual(s.ports.events, []);
  const clock = makeClock();
  const policy = policyFor(clock);
  const ports = {
    ...makePorts(clock, makeRecord(clock, policy)),
    outputSpec: undefined,
  };
  assert.deepEqual(
    await stepOperation(
      'op-1',
      EXEC,
      req(clock, { terminal: 'object', finalOnly: true }),
      ports,
      new AbortController().signal,
    ),
    { kind: 'refused', code: 'output-spec-missing' },
  );
});

test('bindStep unknown or malformed gives unknown with zero sends', async () => {
  for (const bind of [
    { kind: 'unknown' },
    { kind: 'bound', policy: {}, logicalOrdinal: 0 },
  ]) {
    const clock = makeClock();
    const ports = {
      ...makePorts(clock, makeRecord(clock)),
      bindStep: async () => bind,
    };
    const out = await stepOperation(
      'op-1',
      EXEC,
      req(clock),
      ports,
      new AbortController().signal,
    );
    assert.deepEqual(out, { kind: 'unknown', code: 'bind-unknown' });
    assert.equal(ports.invocations.length, 0);
  }
});

// ---------------------------------------------------------------- post-send hardening

const throwingToolCalls = () => {
  const r = text('x');
  Object.defineProperty(r, 'toolCalls', {
    get() {
      throw new Error('getter');
    },
  });
  return r;
};

for (const [name, bad] of [
  ['null', () => null],
  ['a throwing toolCalls getter', throwingToolCalls],
  ['a non-array content', () => ({ ...text('x'), content: 'nope' })],
]) {
  test(`a malformed native result (${name}) settles once as unknown native-malformed and is sticky`, async () => {
    const s = setup({ native: [bad] });
    assert.deepEqual(await s.step(), {
      kind: 'unknown',
      code: 'native-malformed',
    });
    assert.equal(s.ports.settlements.length, 1);
    const o = s.ports.settlements[0].observation;
    assert.equal(o.sent, true);
    assert.equal(o.result, 'interrupted');
    assert.equal(o.code, 'native-malformed');
    assert.equal(o.quantity.state, 'unresolved');
    assert.equal(o.cost.state, 'unresolved');
    assert.ok(s.record.sticky !== undefined);
    assert.deepEqual(await s.step(), {
      kind: 'refused',
      code: 'bind-sticky-stop',
    });
    assert.equal(s.ports.invocations.length, 1);
  });
}

test('close() waits for an in-flight step to settle before closeTask, and later steps are refused', async () => {
  const gate = {};
  const open = new Promise((r) => (gate.release = r));
  const clock = makeClock();
  const policy = policyFor(clock);
  const record = makeRecord(clock, policy);
  const ports = makePorts(clock, record, {
    native: [async () => (await open, text('a'))],
  });
  const lane = await openProposalLane(
    't',
    policy,
    ports,
    EXEC,
    new AbortController().signal,
  );
  const stepP = lane.step(req(clock));
  await tick();
  assert.ok(ports.events.includes('native:1'));
  const closeP = lane.close();
  await tick();
  assert.equal(
    ports.events.some((e) => e.startsWith('close:')),
    false,
  );
  assert.deepEqual(await lane.step(req(clock)), {
    kind: 'refused',
    code: 'owner-closed',
  });
  gate.release();
  assert.equal((await stepP).kind, 'answer');
  assert.equal(await closeP, 'closed');
  assert.ok(
    ports.events.indexOf('settle:1') < ports.events.indexOf('close:closed'),
  );
  assert.equal(await lane.close(), 'refused');
  assert.equal(ports.events.filter((e) => e.startsWith('close:')).length, 1);
});

test('sequential steps do not accumulate abort listeners on a shared signal', async () => {
  const clock = makeClock();
  const policy = policyFor(clock, {
    maxLogicalAttempts: 5,
    maxPhysicalOrdinals: 5,
    quantityCeiling: 1000,
  });
  const record = makeRecord(clock, policy);
  const ports = makePorts(clock, record);
  const ctl = new AbortController();
  const baseline = getEventListeners(ctl.signal, 'abort').length;
  for (let i = 0; i < 4; i += 1)
    assert.equal(
      (await stepOperation('op-1', EXEC, req(clock), ports, ctl.signal)).kind,
      'answer',
    );
  assert.equal(getEventListeners(ctl.signal, 'abort').length, baseline);
});
