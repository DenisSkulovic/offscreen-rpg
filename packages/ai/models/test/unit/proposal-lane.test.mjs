import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import test from 'node:test';

import { stepOperation } from '../../dist/execution/execute-generation.js';

// The lane holds no admission, ordinal or cap state: reserve, authorize and settle are ports, and Usage and the
// consumer own fencing, duplicate and competing attempts, retry bounds and money. These tests prove the lane's own
// ordering, classification, settlement and time handling over scripted ports.
const tick = () => new Promise((resolve) => setImmediate(resolve));
const NOT_SENT = { kind: 'not-sent', acknowledged: true };
const COMPAT = { kind: 'settled-compatible', acknowledged: true };
const known = (value) => ({ state: 'known', value });
const ABSENT = { state: 'absent' };
const START = 100_000_000;
const SETTLE_MARGIN_MS = 1_000;
const CLEANUP_MS = 10_000;

/** Scripted ports; every call is logged in `events`, `invocations` and `settlements`. */
function makePorts(script = {}) {
  const ports = {
    invocations: [],
    settlements: [],
    events: [],
    selectTools: (names) =>
      names.every((n) => ['read', 'write'].includes(n))
        ? Object.fromEntries(names.map((n) => [n, { schemaOnly: n }]))
        : undefined,
    outputSpec: { spec: 'object' },
    async reserveAttempt(attempt) {
      ports.events.push(`reserve:${attempt.logicalAttemptId}`);
      await script.onReserve?.(attempt);
      return script.reserve ?? 'reserved';
    },
    async authorizeDispatch(attempt) {
      ports.events.push(`authorize:${attempt.logicalAttemptId}`);
      await script.onAuthorize?.(attempt);
      return script.authorize ?? 'authorized';
    },
    async settleAttempt(attempt, observation) {
      ports.events.push(`settle:${attempt.logicalAttemptId}`);
      ports.settlements.push({ attempt, observation });
      await script.onSettle?.(attempt, observation);
      const scripted =
        typeof script.settle === 'function'
          ? script.settle(observation, ports.settlements.length)
          : script.settle;
      if (scripted instanceof Error) throw scripted;
      return scripted ?? (observation.sent ? COMPAT : NOT_SENT);
    },
    async invokeNative(request) {
      ports.events.push('native');
      ports.invocations.push({ request });
      const next =
        script.native?.[ports.invocations.length - 1] ??
        script.nativeDefault ??
        stop();
      return typeof next === 'function' ? next(request) : next;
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
/** A step request whose deadline is `deadlineIn` ms from the (possibly mocked) now. */
const req = (over = {}, deadlineIn = 10_000) => ({
  operationRef: 'op-1',
  stepId: `s${seq}`,
  logicalAttemptId: `a${++seq}`,
  instructions: 'be brief',
  messages: [{ role: 'user', content: 'x' }],
  exposure: ['read'],
  finalOnly: false,
  terminal: 'text',
  remaining: {
    deadlineAt: Date.now() + deadlineIn,
    inputTokens: 1,
    outputTokens: 1,
  },
  ...over,
});

function setup(script = {}) {
  const ports = makePorts(script);
  const ctl = new AbortController();
  const step = (over = {}, deadlineIn) =>
    stepOperation('op-1', req(over, deadlineIn), ports, ctl.signal);
  return { ports, ctl, step };
}

/** Mocked setTimeout and Date: the lane's deadline and cleanup bounds run on virtual time. */
function virtualTime(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: START });
  return {
    advance: async (ms) => {
      await tick();
      t.mock.timers.tick(ms);
      await tick();
    },
  };
}

// ---------------------------------------------------------------- classification

test('a call to a tool the step did not offer is a proposal, whether or not the native layer refused it', async () => {
  for (const name of ['nope', 'write']) {
    const plain = setup({ native: [proposal([call('c1', name)])] });
    const out = await plain.step();
    assert.equal(out.kind, 'proposals', name);
    assert.deepEqual(out.calls, [
      { toolCallId: 'c1', toolName: name, input: { id: 'a' } },
    ]);
  }
  const native = proposal(
    [{ ...call('c1', 'nope'), dynamic: true, invalid: true }],
    {
      content: [
        { type: 'tool-call', toolCallId: 'c1' },
        { type: 'tool-error' },
      ],
      responseMessages: [
        {
          role: 'assistant',
          content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'nope' }],
        },
        { role: 'tool', content: [] },
      ],
    },
  );
  const refused = await setup({ native: [native] }).step();
  assert.equal(refused.kind, 'proposals');
  assert.equal(refused.calls[0].toolName, 'nope');
  assert.equal(refused.responseMessages.length, 1);
});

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
    const { step, ports } = setup({ native: [native] });
    const out = await step();
    assert.deepEqual(out, { kind: 'failed', code });
    assert.equal(ports.invocations.length, 1, 'no regeneration');
    assert.equal(ports.settlements.length, 1, 'settled even though rejected');
    assert.equal(
      ports.settlements[0].observation.stop,
      undefined,
      'a rejected output alone requests no stop',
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
  'an undefined-valued extra key': marked(
    {
      providerOptions: {
        openrouter: { reasoning_details: [] },
        extra: undefined,
      },
    },
    MARK(),
  ),
  'a symbol-keyed extra key': marked(
    {
      providerOptions: {
        openrouter: { reasoning_details: [] },
        [Symbol('x')]: 1,
      },
    },
    MARK(),
  ),
  'an own toJSON that would rewrite the stored form': marked(
    {
      providerOptions: {
        openrouter: { reasoning_details: [] },
        toJSON: () => ({ openrouter: { reasoning_details: [] } }),
      },
    },
    MARK(),
  ),
  'a null-prototype object': marked(
    {
      providerOptions: Object.assign(Object.create(null), MARK()),
    },
    MARK(),
  ),
};
for (const [name, native] of Object.entries(contRejects)) {
  test(`continuation rejected: ${name}`, async () => {
    const { step, ports } = setup({ native: [native] });
    const out = await step();
    assert.deepEqual(out, {
      kind: 'failed',
      code: 'unsupported-continuation-state',
    });
    assert.equal(ports.invocations.length, 1, 'no second send');
    assert.equal(ports.settlements.length, 1, 'settled once before the return');
    assert.equal(ports.settlements[0].observation.stop, undefined);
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

// ---------------------------------------------------------------- attempt identity and order

test('the ports see one attempt identity, in the order reserve, authorize, native, settle', async () => {
  const { step, ports } = setup();
  assert.equal((await step({ logicalAttemptId: 'step-1:1' })).kind, 'answer');
  assert.deepEqual(ports.events, [
    'reserve:step-1:1',
    'authorize:step-1:1',
    'native',
    'settle:step-1:1',
  ]);
  assert.deepEqual(ports.settlements[0].attempt, {
    operationId: 'op-1',
    logicalAttemptId: 'step-1:1',
  });
  assert.equal(ports.settlements[0].observation.stop, undefined);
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
  assert.equal(s.ports.settlements[0].observation.stop, undefined);
});

test('abort after authorize and before send: unknown with a stop (unreleased exposure)', async () => {
  const s = setup({ onAuthorize: () => s.ctl.abort() });
  assert.deepEqual(await s.step(), {
    kind: 'unknown',
    code: 'authorization-unreleased',
  });
  assert.equal(s.ports.invocations.length, 0);
  assert.equal(
    s.ports.settlements[0].observation.stop,
    'authorization-unreleased',
  );
});

const honorsAbort = (request) =>
  new Promise((resolve) =>
    request.abortSignal.addEventListener('abort', () => resolve(text('late')), {
      once: true,
    }),
  );

test('abort during the send gives cancelled with the settlement from the port', async () => {
  const s = setup({ native: [honorsAbort] });
  const p = s.step();
  await tick();
  s.ctl.abort();
  assert.deepEqual(await p, { kind: 'cancelled', code: 'caller-abort' });
  const o = s.ports.settlements[0].observation;
  assert.equal(o.result, 'interrupted');
  assert.equal(o.stop, 'caller-abort');
  assert.equal(o.quantity.state, 'known');
  assert.equal(s.ports.invocations.length, 1);
});

test('cancelled settles unresolved when the port reports an unresolved disposition', async () => {
  const s = setup({
    settle: { kind: 'unresolved', reason: 'possibly-dispatched' },
    native: [honorsAbort],
  });
  const p = s.step();
  await tick();
  s.ctl.abort();
  assert.deepEqual(await p, { kind: 'unknown', code: 'possibly-dispatched' });
});

// ---------------------------------------------------------------- deadline (virtual time)

test('the deadline reserves the settle margin: abort exactly at deadline minus margin, never later', async (t) => {
  const time = virtualTime(t);
  const s = setup({ native: [honorsAbort] });
  const p = s.step({}, 5_000);
  await time.advance(5_000 - SETTLE_MARGIN_MS - 1);
  assert.equal(s.ports.settlements.length, 0, 'still waiting for the model');
  await time.advance(1);
  assert.deepEqual(await p, { kind: 'failed', code: 'deadline-exhausted' });
  const o = s.ports.settlements[0].observation;
  assert.equal(o.result, 'interrupted');
  assert.equal(o.stop, 'deadline-exhausted');
  assert.equal(s.ports.invocations.length, 1);
});

test('a deadline already inside the margin refuses with no port call', async (t) => {
  virtualTime(t);
  const s = setup();
  assert.deepEqual(await s.step({}, SETTLE_MARGIN_MS), {
    kind: 'refused',
    code: 'deadline-exhausted',
  });
  assert.deepEqual(s.ports.events, []);
});

test('a deadline reached while reserving releases the attempt: refused, never sent', async (t) => {
  const time = virtualTime(t);
  const s = setup({ onReserve: () => time.advance(5_000) });
  assert.deepEqual(await s.step({}, 5_000), {
    kind: 'refused',
    code: 'deadline-exhausted',
  });
  assert.equal(s.ports.invocations.length, 0);
  assert.equal(s.ports.settlements[0].observation.sent, false);
  assert.equal(s.ports.settlements[0].observation.code, 'deadline-exhausted');
});

test('a caller abort wins over an expired deadline', async (t) => {
  const time = virtualTime(t);
  const s = setup({ native: [honorsAbort] });
  const p = s.step({}, 5_000);
  await tick();
  s.ctl.abort();
  t.mock.timers.tick(5_000);
  await time.advance(0);
  assert.deepEqual(await p, { kind: 'cancelled', code: 'caller-abort' });
});

test('a native call that ignores abort is unknown after the cleanup bound, with unresolved quantity', async (t) => {
  const time = virtualTime(t);
  const s = setup({ native: [() => new Promise(() => undefined)] });
  const p = s.step({}, 5_000);
  await time.advance(5_000 - SETTLE_MARGIN_MS);
  assert.equal(s.ports.settlements.length, 0, 'abort is not completion');
  await time.advance(CLEANUP_MS - 1);
  assert.equal(s.ports.settlements.length, 0, 'bound not yet reached');
  await time.advance(1);
  assert.deepEqual(await p, { kind: 'unknown', code: 'native-hung' });
  const o = s.ports.settlements[0].observation;
  assert.equal(o.quantity.state, 'unresolved');
  assert.equal(o.cleanup, 'unconfirmed');
  assert.equal(o.stop, 'deadline-exhausted');
  assert.equal(s.ports.invocations.length, 1);
});

test('abort fired synchronously inside invokeNative, then a pending call that ignores it: unknown after the cleanup bound', async (t) => {
  const time = virtualTime(t);
  const s = setup({
    native: [
      () => {
        s.ctl.abort();
        return new Promise(() => undefined);
      },
    ],
  });
  const p = s.step();
  await time.advance(CLEANUP_MS - 1);
  assert.equal(s.ports.settlements.length, 0, 'abort is not completion');
  await time.advance(1);
  assert.deepEqual(await p, { kind: 'unknown', code: 'native-hung' });
  const o = s.ports.settlements[0].observation;
  assert.equal(o.stop, 'caller-abort');
  assert.equal(o.quantity.state, 'unresolved');
  assert.equal(s.ports.invocations.length, 1);
});

test('an abort that arrived before invokeNative returns is never replayed to a late listener', async () => {
  const s = setup({
    native: [
      () => {
        s.ctl.abort();
        return Promise.resolve(text('late answer'));
      },
    ],
  });
  const out = await s.step();
  assert.deepEqual(out, { kind: 'cancelled', code: 'caller-abort' });
  assert.equal(s.ports.settlements[0].observation.result, 'interrupted');
});

test('the deadline is measured, not inferred from the timer callback: a slow reserve past the budget is released unsent', async () => {
  // Real timers: the busy wait blocks the event loop, so the timer callback cannot have run when reserve returns.
  const s = setup({
    onReserve: () => {
      const end = performance.now() + 60;
      while (performance.now() < end) {
        // deliberate synchronous block
      }
    },
  });
  assert.deepEqual(await s.step({}, SETTLE_MARGIN_MS + 30), {
    kind: 'refused',
    code: 'deadline-exhausted',
  });
  assert.equal(s.ports.invocations.length, 0);
  assert.equal(s.ports.settlements[0].observation.sent, false);
});

test('a slow authorize past the budget is released with the unreleased-authorization exposure, never sent', async () => {
  const s = setup({
    onAuthorize: () => {
      const end = performance.now() + 60;
      while (performance.now() < end) {
        // deliberate synchronous block
      }
    },
  });
  const out = await s.step({}, SETTLE_MARGIN_MS + 30);
  assert.equal(out.kind, 'unknown');
  assert.equal(s.ports.invocations.length, 0);
  assert.equal(
    s.ports.settlements[0].observation.stop,
    'authorization-unreleased',
  );
});

test('a native result delivered after the deadline timer fired is never accepted', async (t) => {
  const time = virtualTime(t);
  const s = setup({
    native: [
      (request) =>
        new Promise((resolve) => {
          request.abortSignal.addEventListener(
            'abort',
            () => resolve(text('late')),
            {
              once: true,
            },
          );
        }),
    ],
  });
  const p = s.step({}, 5_000);
  await time.advance(5_000 - SETTLE_MARGIN_MS);
  const out = await p;
  assert.equal(out.kind, 'failed');
  assert.equal(s.ports.settlements[0].observation.result, 'interrupted');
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

test('reserve unknown and authorize unknown stay unresolved with no send and no release', async () => {
  const a = setup({ reserve: 'unknown' });
  assert.deepEqual(await a.step(), {
    kind: 'unknown',
    code: 'reserve-unknown',
  });
  assert.deepEqual(a.ports.events.length, 1);
  const b = setup({ authorize: 'unknown' });
  assert.deepEqual(await b.step(), {
    kind: 'unknown',
    code: 'authorization-unknown',
  });
  assert.equal(b.ports.invocations.length, 0);
  assert.equal(b.ports.settlements.length, 0);
});

// ---------------------------------------------------------------- settlement outcomes

test('an unresolved settlement is unknown', async () => {
  const s = setup({ settle: { kind: 'unresolved', reason: 'commit-unknown' } });
  assert.deepEqual(await s.step(), { kind: 'unknown', code: 'commit-unknown' });
  assert.equal(s.ports.invocations.length, 1);
});

test('a held settlement is a failure', async () => {
  const s = setup({ settle: { kind: 'settled-held', reason: 'overrun' } });
  assert.deepEqual(await s.step(), { kind: 'failed', code: 'settled-held' });
});

test('a request without an operation, attempt id or finite deadline is refused with no port call', async () => {
  const s = setup();
  for (const over of [
    { logicalAttemptId: '' },
    { remaining: { deadlineAt: Number.NaN, inputTokens: 1, outputTokens: 1 } },
  ]) {
    assert.deepEqual(await s.step(over), {
      kind: 'refused',
      code: 'request-invalid',
    });
  }
  assert.deepEqual(
    await stepOperation('', req(), s.ports, new AbortController().signal),
    { kind: 'refused', code: 'request-invalid' },
  );
  assert.deepEqual(s.ports.events, []);
});

// ---------------------------------------------------------------- LLM acceptance conditions

test('(1) transient after authorized with not-sent: one send, unknown (authorization-unreleased), no second send', async () => {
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
  test(`(2)/(6) quantity ${name}: settled first, unknown, a quantity-invalid stop`, async () => {
    const s = setup({ native: [{ ...text('ok'), quantity }] });
    assert.deepEqual(await s.step(), {
      kind: 'unknown',
      code: 'quantity-invalid',
    });
    assert.equal(s.ports.settlements.length, 1);
    const o = s.ports.settlements[0].observation;
    assert.equal(o.quantity.state, name === 'absent' ? 'absent' : 'unresolved');
    assert.equal(o.stop, 'quantity-invalid');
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

test('(8) ack-unknown gives unknown, with no further send', async () => {
  const s = setup({ settle: { kind: 'ack-unknown' } });
  assert.deepEqual(await s.step(), {
    kind: 'unknown',
    code: 'settlement-ack-unknown',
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

test('unconfirmed cleanup and a throwing native call are unknown with a cleanup-unconfirmed stop', async () => {
  const a = setup({ native: [{ ...text('x'), cleanup: 'unconfirmed' }] });
  assert.deepEqual(await a.step(), {
    kind: 'unknown',
    code: 'cleanup-unconfirmed',
  });
  assert.equal(a.ports.settlements[0].observation.stop, 'cleanup-unconfirmed');
  const b = setup({ native: [() => Promise.reject(new Error('x'))] });
  assert.deepEqual(await b.step(), { kind: 'unknown', code: 'native-threw' });
  assert.equal(b.ports.settlements[0].observation.quantity.state, 'unresolved');
  assert.equal(b.ports.settlements[0].observation.stop, 'cleanup-unconfirmed');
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
    assert.equal(
      s.ports.settlements[0].observation.stop,
      'cleanup-unconfirmed',
    );
    assert.equal(s.ports.invocations.length, 1);
  });
}

test('sequential steps do not accumulate abort listeners on a shared signal', async () => {
  const ports = makePorts();
  const ctl = new AbortController();
  const baseline = getEventListeners(ctl.signal, 'abort').length;
  for (let i = 0; i < 4; i += 1)
    assert.equal(
      (await stepOperation('op-1', req(), ports, ctl.signal)).kind,
      'answer',
    );
  assert.equal(getEventListeners(ctl.signal, 'abort').length, baseline);
});
