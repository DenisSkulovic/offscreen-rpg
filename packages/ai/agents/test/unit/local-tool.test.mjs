// Specification tests of local tool binding and effect classification: AGT-47 to AGT-57 and
// AGT-76 of REQUIREMENTS.md, through the public `./composition` entry only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import {
  LocalToolRefusal,
  bindLocalTool,
  createToolServices,
} from '../../dist/composition/index.js';

const settleInvocation = (input) =>
  createToolServices().workspaceTools.settle(input);

const ctx = (
  signal = new AbortController().signal,
  effectKey = 'turn-1:e0',
) => ({
  effectKey,
  signal,
});

/**
 * A tool whose operation runs `body(input, observe, signal, context)`. `runs` counts operation calls.
 */
function tool({
  kind = 'write',
  body,
  output = z.strictObject({ id: z.string() }),
  maxInputBytes,
  maxOutputBytes,
} = {}) {
  const state = { runs: 0, received: undefined };
  const binding = bindLocalTool(
    {
      name: 'save_note',
      description: 'Save a note.',
      kind,
      inputSchema: z.strictObject({ text: z.string().max(200) }),
      outputSchema: output,
      ...(maxInputBytes === undefined ? {} : { maxInputBytes }),
      ...(maxOutputBytes === undefined ? {} : { maxOutputBytes }),
    },
    async (input, signal, observe, context) => {
      state.runs += 1;
      state.received = { input, signal, context };
      return body(input, observe, signal, context);
    },
  );
  return { binding, state };
}
const applied = (observe) =>
  observe({ kind: 'known-applied', receiptRef: 'receipt-1' });
const none = (observe) => observe({ kind: 'known-no-effect' });

test('AGT-47 construction refuses a bad tool name and a non-strict input schema', () => {
  const make = (name, inputSchema) =>
    bindLocalTool(
      {
        name,
        description: 'x',
        kind: 'read',
        inputSchema,
        outputSchema: z.strictObject({}),
      },
      async () => ({}),
    );
  for (const name of [
    '__proto__',
    'constructor',
    'prototype',
    'Bad Name',
    '9lives',
    'a'.repeat(65),
  ]) {
    assert.throws(() => make(name, z.strictObject({})), /name/, name);
  }
  assert.throws(() => make('loose', z.object({})), /strict/);
  assert.throws(() => make('loose', z.object({}).passthrough()), /strict/);
  assert.doesNotThrow(() => make('a'.repeat(64), z.strictObject({})));
});

test('AGT-48 checks before the operation refuse and never run it', async () => {
  const { binding, state } = tool({
    body: () => ({ id: 'x' }),
    maxInputBytes: 64,
  });
  const aborted = new AbortController();
  aborted.abort();
  const cases = [
    [
      { text: 'hi' },
      ctx(aborted.signal),
      { kind: 'cancelled', effect: 'none' },
    ],
    [
      { text: 1n },
      ctx(),
      { kind: 'recoverable', code: 'invalid-input', detail: 'not-json' },
    ],
    [
      JSON.parse('{"text":"x","__proto__":{}}'),
      ctx(),
      { kind: 'recoverable', code: 'invalid-input', detail: 'unsafe-key' },
    ],
    [
      { text: 'x', nested: { constructor: 1 } },
      ctx(),
      { kind: 'recoverable', code: 'invalid-input', detail: 'unsafe-key' },
    ],
    [
      { text: 'x', [Symbol('s')]: 1 },
      ctx(),
      { kind: 'recoverable', code: 'invalid-input', detail: 'unsafe-key' },
    ],
    [
      { text: '€'.repeat(30) },
      ctx(),
      { kind: 'recoverable', code: 'input-too-large' },
    ], // 90 bytes > 64
    [
      { text: 'x', extra: 1 },
      ctx(),
      {
        kind: 'recoverable',
        code: 'invalid-input',
        detail: '(root):unrecognized_keys',
      },
    ],
    [
      { text: 5 },
      ctx(),
      {
        kind: 'recoverable',
        code: 'invalid-input',
        detail: 'text:invalid_type',
      },
    ],
  ];
  for (const [input, context, outcome] of cases) {
    const result = await binding.invoke(input, context);
    assert.deepEqual(result.outcome, outcome);
    assert.deepEqual(result.disposition, { kind: 'known-no-effect' });
  }
  assert.equal(state.runs, 0);
});

test('AGT-49 the operation receives the validated input, the signal, an observer and the effect key', async () => {
  const { binding, state } = tool({
    body: (_input, observe) => {
      applied(observe);
      return { id: 'n1' };
    },
  });
  const controller = new AbortController();
  const result = await binding.invoke(
    { text: 'hello' },
    ctx(controller.signal, 'turn-9:e4'),
  );
  assert.deepEqual(result.outcome, { kind: 'ok', output: { id: 'n1' } });
  assert.deepEqual(state.received.input, { text: 'hello' });
  assert.equal(state.received.signal, controller.signal);
  assert.equal(state.received.context.effectKey, 'turn-9:e4');
});

test('AGT-50 an applied report is never replaced, and an unresolved one never becomes no effect', async () => {
  const kept = await tool({
    body: (_i, observe) => {
      applied(observe);
      none(observe);
      observe({ kind: 'unresolved' });
      return { id: 'x' };
    },
  }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(kept.disposition, {
    kind: 'known-applied',
    receiptRef: 'receipt-1',
  });
  assert.equal(kept.outcome.kind, 'ok');
  const unresolved = await tool({
    body: (_i, observe) => {
      observe({ kind: 'unresolved', recoveryRef: 'held-1' });
      none(observe);
      return { id: 'x' };
    },
  }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(unresolved.outcome, {
    kind: 'unknown',
    recoveryRef: 'held-1',
  });
});

test('AGT-51 a read has no effect unless reported; a write without a report is unknown', async () => {
  const read = await tool({
    kind: 'read',
    body: () => ({ id: 'x' }),
  }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(read.outcome, { kind: 'ok', output: { id: 'x' } });
  const returned = await tool({ body: () => ({ id: 'x' }) }).binding.invoke(
    { text: 'a' },
    ctx(),
  );
  assert.deepEqual(returned.outcome, {
    kind: 'unknown',
    recoveryRef: 'turn-1:e0',
  });
  const thrown = await tool({
    body: () => {
      throw new LocalToolRefusal('recoverable', 'stale');
    },
  }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(thrown.outcome, {
    kind: 'unknown',
    recoveryRef: 'turn-1:e0',
  });
});

test('AGT-52 an output that fails its schema or limit is projection-failed with the known effect, or unknown', async () => {
  const badSchema = await tool({
    body: (_i, observe) => {
      applied(observe);
      return { id: 7 };
    },
  }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(badSchema.outcome, {
    kind: 'failed',
    code: 'projection-failed',
    effect: 'applied',
  });
  assert.deepEqual(badSchema.disposition, {
    kind: 'known-applied',
    receiptRef: 'receipt-1',
  });
  const tooLarge = await tool({
    maxOutputBytes: 10,
    body: (_i, observe) => {
      applied(observe);
      return { id: 'x'.repeat(20) };
    },
  }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(tooLarge.outcome, {
    kind: 'failed',
    code: 'projection-failed',
    effect: 'applied',
  });
  const readBad = await tool({
    kind: 'read',
    body: () => ({ id: 7 }),
  }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(readBad.outcome, {
    kind: 'failed',
    code: 'projection-failed',
    effect: 'none',
  });
  const unknown = await tool({ body: () => ({ id: 7 }) }).binding.invoke(
    { text: 'a' },
    ctx(),
  );
  assert.equal(unknown.outcome.kind, 'unknown');
});

test('AGT-53 a refusal counts only with a known no effect; other errors fail with the known effect', async () => {
  const throwing = (fact, error) =>
    tool({
      body: (_i, observe) => {
        fact?.(observe);
        throw error;
      },
    }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(
    (await throwing(none, new LocalToolRefusal('recoverable', 'stale', 'r2')))
      .outcome,
    {
      kind: 'recoverable',
      code: 'stale',
      detail: 'r2',
    },
  );
  assert.deepEqual(
    (await throwing(none, new LocalToolRefusal('denied', 'not-yours'))).outcome,
    {
      kind: 'denied',
      code: 'not-yours',
      effect: 'none',
    },
  );
  assert.deepEqual(
    (await throwing(none, new LocalToolRefusal('failed', 'corrupt'))).outcome,
    {
      kind: 'failed',
      code: 'corrupt',
      effect: 'none',
    },
  );
  assert.deepEqual(
    (await throwing(applied, new LocalToolRefusal('recoverable', 'stale')))
      .outcome,
    {
      kind: 'failed',
      code: 'operation-refused-after-effect',
      effect: 'applied',
    },
  );
  assert.deepEqual((await throwing(none, new Error('boom'))).outcome, {
    kind: 'failed',
    code: 'operation-error',
    effect: 'none',
  });
  assert.deepEqual((await throwing(applied, new Error('boom'))).outcome, {
    kind: 'failed',
    code: 'operation-error',
    effect: 'applied',
  });
  assert.equal(
    (await throwing(undefined, new Error('boom'))).outcome.kind,
    'unknown',
  );
});

test('AGT-54 only a denied LocalToolRefusal is an authority refusal', async () => {
  for (const name of [
    'PermissionError',
    'AuthorityDenied',
    'LocalToolRefusal',
  ]) {
    const error = Object.assign(new Error('nope'), {
      name,
      refusal: 'denied',
      code: 'authority-denied',
    });
    const result = await tool({
      body: (_i, observe) => {
        none(observe);
        throw error;
      },
    }).binding.invoke({ text: 'a' }, ctx());
    assert.deepEqual(
      result.outcome,
      { kind: 'failed', code: 'operation-error', effect: 'none' },
      name,
    );
  }
});

test('AGT-55 an abort during the operation is cancelled with the known effect, or unknown, and drops the output', async () => {
  const abortingWith = (kind, fact) => {
    const controller = new AbortController();
    return tool({
      kind,
      body: (_i, observe) => {
        fact?.(observe);
        controller.abort();
        return { id: 'late' };
      },
    }).binding.invoke({ text: 'a' }, ctx(controller.signal));
  };
  assert.deepEqual((await abortingWith('write', applied)).outcome, {
    kind: 'cancelled',
    effect: 'applied',
  });
  assert.deepEqual((await abortingWith('write', none)).outcome, {
    kind: 'cancelled',
    effect: 'none',
  });
  assert.deepEqual((await abortingWith('read')).outcome, {
    kind: 'cancelled',
    effect: 'none',
  });
  assert.deepEqual((await abortingWith('write')).outcome, {
    kind: 'unknown',
    recoveryRef: 'turn-1:e0',
  });
});

test('AGT-56 an unknown outcome carries the operation’s recovery reference, else the effect key', async () => {
  const withRef = await tool({
    body: (_i, observe) => {
      observe({ kind: 'unresolved', recoveryRef: 'held-1' });
      throw new Error('lost ack');
    },
  }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(withRef.outcome, { kind: 'unknown', recoveryRef: 'held-1' });
  const withoutRef = await tool({
    body: (_i, observe) => {
      observe({ kind: 'unresolved' });
      throw new Error('lost ack');
    },
  }).binding.invoke({ text: 'a' }, ctx(undefined, 'turn-2:e3'));
  assert.deepEqual(withoutRef.outcome, {
    kind: 'unknown',
    recoveryRef: 'turn-2:e3',
  });
});

test('AGT-57 the reported effect is kept apart from the model-visible outcome', async () => {
  const result = await tool({
    body: (_i, observe) => {
      applied(observe);
      return { id: 'n1' };
    },
  }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(result.outcome, { kind: 'ok', output: { id: 'n1' } });
  assert.deepEqual(result.disposition, {
    kind: 'known-applied',
    receiptRef: 'receipt-1',
  });
  assert.ok(!JSON.stringify(result.outcome).includes('receipt-1'));
  const silent = await tool({
    kind: 'read',
    body: () => ({ id: 'x' }),
  }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(silent.disposition, { kind: 'none-observed' });
});

test('AGT-76 settleInvocation classifies an operation and output check the caller supplies', async () => {
  assert.deepEqual(Object.keys(createToolServices()), ['workspaceTools']);
  const settle = (over) =>
    settleInvocation({
      isWrite: true,
      signal: new AbortController().signal,
      effectKey: 'turn-1:e5',
      run: async () => ({ id: 'x' }),
      project: (value) => ({ ok: true, output: value }),
      ...over,
    });
  assert.deepEqual(
    (await settle({ run: async (observe) => (applied(observe), { id: 'x' }) }))
      .outcome,
    {
      kind: 'ok',
      output: { id: 'x' },
    },
  );
  assert.deepEqual((await settle({})).outcome, {
    kind: 'unknown',
    recoveryRef: 'turn-1:e5',
  });
  assert.deepEqual(
    (await settle({ isWrite: false, project: () => ({ ok: false }) })).outcome,
    {
      kind: 'failed',
      code: 'projection-failed',
      effect: 'none',
    },
  );
  assert.deepEqual(
    (
      await settle({
        run: async (observe) => {
          none(observe);
          throw new LocalToolRefusal('recoverable', 'busy');
        },
      })
    ).outcome,
    { kind: 'recoverable', code: 'busy' },
  );
});
