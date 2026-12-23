// Specification tests of what `invoke` makes of one native result (MOD-12 to MOD-18, MOD-30). The native call is
// scripted, for results the AI SDK adapter does not produce at the pinned version but `invoke` must never accept.
import assert from 'node:assert/strict';
import test from 'node:test';

import { StepInvocationService } from '../../dist/execution/step/step-invocation.service.js';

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

/** One step over a native call that asks the permit and then answers as scripted; `sends` counts the calls. */
function step(answer, { deadlineIn = 10_000, ...over } = {}) {
  const caller = new AbortController();
  const run = { caller, sends: 0 };
  const nativeStep = {
    invokeNative: async (request, ports) => {
      run.sends += 1;
      ports.consume(new Uint8Array(1));
      return typeof answer === 'function'
        ? answer(request.abortSignal, caller)
        : answer;
    },
  };
  run.outcome = new StepInvocationService(
    nativeStep,
    undefined,
    undefined,
    CLEANUP_MS,
  ).invoke(
    {
      instructions: 'be brief',
      messages: [{ role: 'user', content: 'x' }],
      toolChoice: 'auto',
      tools: { read: {} },
      maxOutputTokens: 1,
      abortSignal: caller.signal,
      ...over,
    },
    { deadlineAt: Date.now() + deadlineIn, consume: () => true },
  );
  return run;
}
/** The outcome's kind and code, after checking that the step was sent once and no more. */
async function verdict(answer, over) {
  const run = step(answer, over);
  const { result, possiblySent } = await run.outcome;
  assert.equal(run.sends, 1);
  assert.equal(possiblySent, true);
  return result.code === undefined
    ? result.kind
    : `${result.kind} ${result.code}`;
}

// ---- validation ---------------------------------------------------------------------------------------------------

test('MOD-12: an object step whose result carries no object fails', async () => {
  assert.equal(
    await verdict(text('x'), { tools: undefined, output: {} }),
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
  test(`MOD-13: proposals with ${name} fail the step`, async () => {
    assert.equal(await verdict(result), `failed ${code}`);
  });
}

test('MOD-13: a call in a step without tools is refused', async () => {
  assert.equal(
    await verdict(proposal(), { tools: undefined }),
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
  test(`MOD-14: ${name} fails the step`, async () => {
    assert.equal(await verdict(result), `failed ${code}`);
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

test('MOD-15: the empty marker corroborated by the native content is carried as it came', async () => {
  for (const key of ['providerOptions', 'providerMetadata']) {
    const result = marked({ [key]: MARK });
    const outcome = await step(result).outcome;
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
  test(`MOD-15: continuation state with ${name} fails the step`, async () => {
    assert.equal(
      await verdict(result),
      'failed unsupported-continuation-state',
    );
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
  'a native call that threw': [
    () => Promise.reject(new Error('x')),
    'native-threw',
  ],
  'no result': [() => null, 'native-malformed'],
  'content that is not a list': [
    text('x', { content: 'no' }),
    'native-malformed',
  ],
  'a result that cannot be read': [throwing, 'native-malformed'],
};
for (const [name, [answer, code]] of Object.entries(uncertain)) {
  test(`MOD-18: ${name} is unknown`, async () => {
    assert.equal(await verdict(answer), `unknown ${code}`);
  });
}

test('MOD-18: a complete reply is accepted though its token count is unreadable', async () => {
  assert.equal(
    await verdict(text('x', { quantity: { state: 'unresolved' } })),
    'answer',
  );
});

// ---- stopping, on virtual time ------------------------------------------------------------------------------------

const onAbort = (signal) =>
  new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve(text('late')), {
      once: true,
    });
  });
const never = () => new Promise(() => undefined);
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
  assert.deepEqual((await run.outcome).result, {
    kind: 'failed',
    code: 'deadline-exhausted',
  });
});

test('MOD-16: an answer completed by the abort is cancelled, also when the deadline has passed as well', async (t) => {
  virtualTime(t);
  const cancelled = { kind: 'cancelled', code: 'caller-abort' };
  const early = step((_signal, caller) => (caller.abort(), text('late')));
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
  const run = step((_signal, caller) => (caller.abort(), never()));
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
    const nativeStep = {
      invokeNative: async () => {
        if (abort) {
          caller.abort();
        }
        return text('x');
      },
    };
    const outcome = await new StepInvocationService(
      nativeStep,
      undefined,
      undefined,
      CLEANUP_MS,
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
