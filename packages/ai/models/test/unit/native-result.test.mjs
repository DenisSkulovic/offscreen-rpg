// Specification tests of what a step makes of one native result (MOD-12 to MOD-18, MOD-30). Native results the AI SDK
// adapter does not produce at the pinned version, but a step must never accept, go to the outcome rule; the stops go
// through `invoke` over a scripted provider stream.
import assert from 'node:assert/strict';
import test from 'node:test';

import { StepInvocationService } from '../../dist/execution/step/step-invocation.service.js';
import { toSentOutcome } from '../../dist/execution/step/step-outcome.rules.js';

const CLEANUP_MS = 2_000;
const tick = () => new Promise((resolve) => setImmediate(resolve));

const native = (over) => ({
  kind: 'ok',
  finishReason: 'stop',
  toolCalls: [],
  content: [],
  responseMessages: [],
  quantity: { state: 'known', value: 5 },
  cost: { state: 'absent' },
  cleanup: 'confirmed',
  ...over,
});
const text = (t, over) =>
  native({
    content: [{ type: 'text', text: t }],
    responseMessages: [
      { role: 'assistant', content: [{ type: 'text', text: t }] },
    ],
    ...over,
  });
const call = (over) => ({
  toolCallId: 'c1',
  toolName: 'read',
  input: { id: 'a' },
  ...over,
});
const part = (over) => ({ type: 'tool-call', ...call(over) });
const reply = (...content) => [{ role: 'assistant', content }];
const proposal = (calls = [call()], over = {}) =>
  native({
    finishReason: 'tool-calls',
    toolCalls: calls,
    content: calls.map(part),
    responseMessages: reply(...calls.map(part)),
    ...over,
  });

const CAPS = { events: 10, textUnits: 10, metadataBytes: 10, rawBytes: 10 };

const requestOf = (over) => ({
  instructions: 'be brief',
  messages: [{ role: 'user', content: 'x' }],
  toolChoice: 'auto',
  tools: { read: {} },
  maxOutputTokens: 1,
  ...over,
});
/** The outcome of a sent step whose native call answered this. */
const outcomeOf = (result, over) =>
  toSentOutcome(requestOf(over), {
    sent: { threw: false, native: result },
    effectIds: [],
    cause: undefined,
  });
const verdictOf = ({ result }) =>
  result.code === undefined ? result.kind : `${result.kind} ${result.code}`;
/** The outcome's kind and code of a possibly sent step. */
function verdict(result, over) {
  const outcome = outcomeOf(result, over);
  assert.equal(outcome.possiblySent, true);
  return verdictOf(outcome);
}

/** The SDK's completed step of a plain answer, and a provider stream that ends with it. */
const completed = (t) => ({
  finishReason: 'stop',
  text: t,
  toolCalls: [],
  content: [{ type: 'text', text: t }],
  response: { messages: text(t).responseMessages },
  usage: { totalTokens: 5 },
});
const ended = async () => ({ done: true });
const reader = (read) => ({ read, cancel: async () => undefined });
const answered = (hooks, t = 'late') => {
  hooks.onStepEnd(completed(t));
  return reader(ended);
};

/** One step over a provider whose stream asks the permit and then answers as scripted; `sends` counts the streams. */
function step(stream, { deadlineIn = 10_000 } = {}) {
  const caller = new AbortController();
  const run = { caller, sends: 0 };
  const provider = {
    openStream: (request, ports, _guard, hooks) => {
      run.sends += 1;
      ports.consume(new Uint8Array(1));
      return stream(hooks, request.abortSignal, caller);
    },
  };
  run.outcome = new StepInvocationService(
    provider,
    CAPS,
    CLEANUP_MS,
    undefined,
  ).invoke(requestOf({ abortSignal: caller.signal }), {
    deadlineAt: Date.now() + deadlineIn,
    consume: () => true,
  });
  return run;
}

// ---- validation ---------------------------------------------------------------------------------------------------

test('MOD-12: an object step whose result carries no object fails', () => {
  assert.equal(
    verdict(text('x'), { tools: undefined, output: {} }),
    'failed object-missing',
  );
});

const malformedCalls = {
  'no calls': [proposal([]), 'no-tool-calls'],
  'an empty call id': [proposal([call({ toolCallId: '' })]), 'invalid-call'],
  'a repeated call id': [proposal([call(), call()]), 'duplicate-call-id'],
  'no tool name': [proposal([call({ toolName: undefined })]), 'invalid-call'],
  'input that is not JSON': [
    proposal([call({ input: { f: () => 1 } })]),
    'invalid-input',
  ],
  'an invalid call without the native refusal': [
    proposal([call({ invalid: true })]),
    'invalid-input',
  ],
  'a dynamic call': [proposal([call({ dynamic: true })]), 'invalid-input'],
  'response messages that name another call': [
    proposal([call()], { responseMessages: reply(part({ toolCallId: 'c2' })) }),
    'response-mismatch',
  ],
};
for (const [name, [result, code]] of Object.entries(malformedCalls)) {
  test(`MOD-13: proposals with ${name} fail the step`, () => {
    assert.equal(verdict(result), `failed ${code}`);
  });
}

test('MOD-13: a call in a step without tools is refused', () => {
  assert.equal(
    verdict(proposal(), { tools: undefined }),
    'refused final-only-proposal',
  );
});

const unsupported = {
  'an unnamed finish': [
    text('x', { finishReason: 'other' }),
    'unexpected-finish',
  ],
  'calls on stop': [text('x', { toolCalls: [call()] }), 'calls-on-stop'],
  'a tool approval': [
    proposal([call()], { content: [{ type: 'tool-approval-request' }] }),
    'unsupported-content',
  ],
  'a tool result': [
    proposal([call()], { content: [{ type: 'tool-result' }] }),
    'unsupported-content',
  ],
  'a tool result message': [
    proposal([call()], {
      responseMessages: [...reply(part()), { role: 'tool', content: [] }],
    }),
    'unsupported-response',
  ],
};
for (const [name, [result, code]] of Object.entries(unsupported)) {
  test(`MOD-14: ${name} fails the step`, () => {
    assert.equal(verdict(result), `failed ${code}`);
  });
}

// ---- continuation state --------------------------------------------------------------------------------------------

const MARK = { openrouter: { reasoning_details: [] } };
/** A proposal whose replayed call carries `options`, corroborated by `metadata` in the native content. */
const marked = (options, metadata = MARK) =>
  proposal([call()], {
    content: [{ ...part(), ...(metadata && { providerMetadata: metadata }) }],
    responseMessages: reply({ ...part(), ...options }),
  });

test('MOD-15: the empty marker corroborated by the native content is carried as it came', () => {
  for (const key of ['providerOptions', 'providerMetadata']) {
    const result = marked({ [key]: MARK });
    const outcome = outcomeOf(result);
    assert.equal(outcome.result.kind, 'proposals');
    assert.deepEqual(outcome.result.responseMessages, result.responseMessages);
  }
});

const withOptions = (providerOptions) => marked({ providerOptions });
const details = { openrouter: { reasoning_details: [{ type: 'x' }] } };
const unsupportedState = {
  'another provider': withOptions({ anthropic: { reasoning_details: [] } }),
  'an extra key beside the details': withOptions({
    openrouter: { reasoning_details: [], provider: { order: ['x'] } },
  }),
  'an extra provider': withOptions({ ...MARK, other: {} }),
  'an extra key without a value': withOptions({ ...MARK, extra: undefined }),
  'a symbol key': withOptions({ ...MARK, [Symbol('x')]: 1 }),
  'its own toJSON': withOptions({ ...MARK, toJSON: () => MARK }),
  'no prototype': withOptions(Object.assign(Object.create(null), MARK)),
  'details that are not a list': withOptions({
    openrouter: { reasoning_details: {} },
  }),
  'nonempty details': marked({ providerOptions: details }, details),
  'no corroboration': marked({ providerOptions: MARK }, null),
  'corroboration of another shape': marked(
    { providerOptions: MARK },
    { openrouter: { reasoning_details: [], annotations: [] } },
  ),
  'options on a text part': proposal([call()], {
    responseMessages: reply(
      { type: 'text', text: 'a', providerOptions: MARK },
      part(),
    ),
  }),
  'options on the message': proposal([call()], {
    responseMessages: [
      { role: 'assistant', providerOptions: MARK, content: [part()] },
    ],
  }),
  'a reasoning part': proposal([call()], {
    responseMessages: reply({ type: 'reasoning', text: 'r' }, part()),
  }),
  'a file part': proposal([call()], {
    responseMessages: reply({ type: 'file', data: 'x' }, part()),
  }),
  'options on an answer': text('x', {
    responseMessages: reply({
      type: 'text',
      text: 'x',
      providerOptions: details,
    }),
  }),
};
for (const [name, result] of Object.entries(unsupportedState)) {
  test(`MOD-15: continuation state with ${name} fails the step`, () => {
    assert.equal(verdict(result), 'failed unsupported-continuation-state');
  });
}

// ---- uncertain exposure -------------------------------------------------------------------------------------------

const throwing = () =>
  Object.defineProperty(text('x'), 'toolCalls', {
    get() {
      throw new Error('getter');
    },
  });
const uncertain = {
  'unconfirmed cleanup': [
    text('x', { cleanup: 'unconfirmed' }),
    'cleanup-unconfirmed',
  ],
  'unconfirmed cleanup of an invalid result': [
    text('', { cleanup: 'unconfirmed' }),
    'cleanup-unconfirmed',
  ],
  'no result': [null, 'native-malformed'],
  'content that is not a list': [
    text('x', { content: 'no' }),
    'native-malformed',
  ],
  'a result that cannot be read': [throwing(), 'native-malformed'],
};
for (const [name, [result, code]] of Object.entries(uncertain)) {
  test(`MOD-18: ${name} is unknown`, () => {
    assert.equal(verdict(result), `unknown ${code}`);
  });
}

test('MOD-18: a native call that threw is unknown', async () => {
  const run = step(() => {
    throw new Error('x');
  });
  const outcome = await run.outcome;
  assert.equal(run.sends, 1);
  assert.equal(outcome.possiblySent, true);
  assert.equal(verdictOf(outcome), 'unknown native-threw');
});

test('MOD-18: a complete reply is accepted though its token count is unreadable', () => {
  assert.equal(
    verdict(text('x', { quantity: { state: 'unresolved' } })),
    'answer',
  );
});

// ---- stopping, on virtual time ------------------------------------------------------------------------------------

const onAbort = (hooks, signal) =>
  reader(
    () =>
      new Promise((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            hooks.onStepEnd(completed('late'));
            resolve({ done: true });
          },
          { once: true },
        );
      }),
  );
const never = () => reader(() => new Promise(() => undefined));
function virtualTime(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100_000_000 });
  return async (ms) => {
    await tick();
    t.mock.timers.tick(ms);
    await tick();
  };
}

test('MOD-16: the step stops at its deadline, not before, and an answer completed by the stop is not accepted', async (t) => {
  const advance = virtualTime(t);
  let returned = false;
  const run = step(onAbort, { deadlineIn: 5_000 });
  void run.outcome.then(() => (returned = true));
  await advance(4_999);
  assert.equal(returned, false);
  await advance(1);
  assert.equal(run.sends, 1);
  assert.deepEqual((await run.outcome).result, {
    kind: 'failed',
    code: 'deadline-exhausted',
  });
});

test('MOD-16: an answer completed by the abort is cancelled, also when the deadline has passed as well', async (t) => {
  virtualTime(t);
  const cancelled = { kind: 'cancelled', code: 'caller-abort' };
  const early = step(
    (hooks, _signal, caller) => (caller.abort(), answered(hooks)),
  );
  assert.deepEqual((await early.outcome).result, cancelled);
  const both = step(onAbort, { deadlineIn: 5_000 });
  await tick();
  both.caller.abort();
  t.mock.timers.tick(5_000);
  assert.deepEqual((await both.outcome).result, cancelled);
});

test('MOD-30: a native call that ignores the stop is unknown exactly at the cleanup bound', async (t) => {
  const advance = virtualTime(t);
  let returned = false;
  const run = step((_hooks, _signal, caller) => (caller.abort(), never()));
  void run.outcome.then(() => (returned = true));
  await advance(CLEANUP_MS - 1);
  assert.equal(returned, false);
  await advance(1);
  const outcome = await run.outcome;
  assert.deepEqual(outcome.result, { kind: 'unknown', code: 'native-hung' });
  assert.equal(outcome.cleanup, 'unconfirmed');
});

test('MOD-17: a native call that ends without asking the permit is proven unsent, whatever ended it', async () => {
  const unasked = async (abort) => {
    const caller = new AbortController();
    const provider = {
      openStream: (_request, _ports, _guard, hooks) => {
        if (abort) {
          caller.abort();
        }
        return answered(hooks, 'x');
      },
    };
    const outcome = await new StepInvocationService(
      provider,
      CAPS,
      CLEANUP_MS,
      undefined,
    ).invoke(
      { toolChoice: 'none', messages: [], abortSignal: caller.signal },
      { deadlineAt: Date.now() + 10_000, consume: () => true },
    );
    assert.equal(outcome.possiblySent, false);
    assert.equal(outcome.evidence, undefined);
    return outcome.result.kind;
  };
  assert.equal(await unasked(false), 'refused');
  assert.equal(await unasked(true), 'cancelled');
});
