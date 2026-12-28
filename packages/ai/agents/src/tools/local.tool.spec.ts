// Specification of a host-owned tool: construction and exact input validation (AGT-47, AGT-48) and
// what its operation receives and returns (AGT-49, AGT-52).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import { applied, ctx } from '../../test/fixtures/invocation.js';
import type { InvocationContext, ObserveEffect } from './invocation.types.js';
import { LocalTool } from './local.tool.js';
import { InvocationSettlementService } from './invocation-settlement.service.js';

const settlement = new InvocationSettlementService();

type Note = Readonly<{ text: string }>;
/** A tool whose operation runs `body`. `state.runs` counts operation calls. */
function tool({
  kind = 'write',
  body = () => ({ id: 'x' }),
  maxInputBytes,
  maxOutputBytes,
}: Readonly<{
  kind?: 'read' | 'write';
  body?: (input: Note, observe: ObserveEffect) => { id: unknown };
  maxInputBytes?: number;
  maxOutputBytes?: number;
}> = {}) {
  const state: {
    runs: number;
    received?: {
      input: Note;
      signal: AbortSignal;
      context: InvocationContext | undefined;
    };
  } = { runs: 0 };
  const binding = new LocalTool(
    {
      name: 'save_note',
      description: 'Save a note.',
      kind,
      inputSchema: z.strictObject({ text: z.string().max(2000) }),
      outputSchema: z.strictObject({ id: z.string() }),
      ...(maxInputBytes === undefined ? {} : { maxInputBytes }),
      ...(maxOutputBytes === undefined ? {} : { maxOutputBytes }),
    },
    (input, signal, observe, context) => {
      state.runs += 1;
      state.received = { input, signal, context };
      return new Promise((resolve) => {
        // An operation may return what its output type does not allow.
        resolve(Object.assign({ id: '' }, body(input, observe)));
      });
    },
    settlement,
  );
  return { binding, state };
}
const appliedWith = (id: unknown) => (_input: Note, observe: ObserveEffect) => {
  applied(observe);
  return { id };
};

test('AGT-47 construction refuses a bad tool name and a non-strict input schema', () => {
  const make = (name: string, inputSchema: z.ZodType) =>
    new LocalTool(
      {
        name,
        description: 'x',
        kind: 'read',
        inputSchema,
        outputSchema: z.strictObject({}),
      },
      () => Promise.resolve({}),
      settlement,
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
  assert.throws(() => make('loose', z.looseObject({})), /strict/);
  assert.throws(() => make('loose', z.string()), /strict/);
  assert.doesNotThrow(() => make('a'.repeat(64), z.strictObject({})));
});

test('AGT-125 a binding exposes its name, kind and a frozen definition without anything executable', () => {
  const { binding } = tool();
  assert.equal(binding.name, 'save_note');
  assert.equal(binding.kind, 'write');
  assert.equal(binding.definition.description, 'Save a note.');
  assert.equal('execute' in binding.definition, false);
  assert.ok(Object.isFrozen(binding.definition));
  assert.ok(Object.isFrozen(binding));
});

test('AGT-48 AGT-131 AGT-133 AGT-134 checks before the operation refuse and never run it', async () => {
  const { binding, state } = tool({ maxInputBytes: 64 });
  const aborted = new AbortController();
  aborted.abort();
  const invalid = (detail: string) => ({
    kind: 'recoverable',
    code: 'invalid-input',
    detail,
  });
  const cases = [
    [
      { text: 'hi' },
      ctx(aborted.signal),
      { kind: 'cancelled', effect: 'none' },
    ],
    [{ text: 1n }, ctx(), invalid('not-json')],
    [JSON.parse('{"text":"x","__proto__":{}}'), ctx(), invalid('unsafe-key')],
    [{ text: 'x', nested: { constructor: 1 } }, ctx(), invalid('unsafe-key')],
    [{ text: 'x', [Symbol('s')]: 1 }, ctx(), invalid('unsafe-key')],
    [
      { text: '€'.repeat(30) }, // 90 bytes > 64
      ctx(),
      { kind: 'recoverable', code: 'input-too-large' },
    ],
    [{ text: 'x', extra: 1 }, ctx(), invalid('(root):unrecognized_keys')],
    [{ text: 5 }, ctx(), invalid('text:invalid_type')],
  ] as const;
  for (const [input, context, outcome] of cases) {
    const result = await binding.invoke(input, context);
    assert.deepEqual(result.outcome, outcome);
    assert.deepEqual(result.disposition, { kind: 'known-no-effect' });
  }
  assert.equal(state.runs, 0);
});

test('AGT-49 the operation receives the validated input, the signal, an observer and the effect key', async () => {
  const { binding, state } = tool({ body: appliedWith('n1') });
  const controller = new AbortController();
  const result = await binding.invoke(
    { text: 'hello' },
    ctx(controller.signal, 'turn-9:e4'),
  );
  assert.deepEqual(result.outcome, { kind: 'ok', output: { id: 'n1' } });
  assert.ok(state.received);
  assert.deepEqual(state.received.input, { text: 'hello' });
  assert.equal(state.received.signal, controller.signal);
  assert.equal(state.received.context?.effectKey, 'turn-9:e4');
});

test('AGT-51 a write that reports nothing is unknown under its effect key', async () => {
  const result = await tool().binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(result.outcome, {
    kind: 'unknown',
    recoveryRef: 'turn-1:e0',
  });
  const read = await tool({ kind: 'read' }).binding.invoke(
    { text: 'a' },
    ctx(),
  );
  assert.deepEqual(read.outcome, { kind: 'ok', output: { id: 'x' } });
});

test('AGT-52 an output that fails its schema is projection-failed with the known effect, or unknown', async () => {
  const badSchema = await tool({ body: appliedWith(7) }).binding.invoke(
    { text: 'a' },
    ctx(),
  );
  const failed = (effect: 'none' | 'applied') => ({
    kind: 'failed',
    code: 'projection-failed',
    effect,
  });
  assert.deepEqual(badSchema.outcome, failed('applied'));
  assert.deepEqual(badSchema.disposition, {
    kind: 'known-applied',
    receiptRef: 'receipt-1',
  });
  const readBad = await tool({
    kind: 'read',
    body: () => ({ id: 7 }),
  }).binding.invoke({ text: 'a' }, ctx());
  assert.deepEqual(readBad.outcome, failed('none'));
  const unknown = await tool({ body: () => ({ id: 7 }) }).binding.invoke(
    { text: 'a' },
    ctx(),
  );
  assert.equal(unknown.outcome.kind, 'unknown');
});

test('AGT-186 AGT-184 an output over its limit leaves an ok note with both sizes, which says of a change that it was made', async () => {
  const over = async (kind: 'read' | 'write') => {
    const { outcome, disposition } = await tool({
      kind,
      maxOutputBytes: 10,
      body: kind === 'write' ? appliedWith('x'.repeat(20)) : longRead,
    }).binding.invoke({ text: 'a' }, ctx());
    const note: unknown = Reflect.get(outcome, 'output');
    return {
      kind: outcome.kind,
      code: String(Reflect.get(Object(note), 'code')),
      detail: String(Reflect.get(Object(note), 'detail')),
      disposition: disposition.kind,
    };
  };
  const longRead = () => ({ id: 'x'.repeat(20) });
  const written = await over('write');
  assert.equal(written.kind, 'ok');
  assert.equal(written.code, 'result-too-large');
  assert.equal(written.disposition, 'known-applied');
  assert.match(written.detail, /29/);
  assert.match(written.detail, /10/);
  assert.match(written.detail, /change was made.*(do not|not to be) repeat/i);
  const seen = await over('read');
  assert.equal(seen.kind, 'ok');
  assert.equal(seen.code, 'result-too-large');
  assert.doesNotMatch(seen.detail, /change was made/i);
});

test('AGT-51 AGT-186 a write that reported nothing stays unknown when its output is too large', async () => {
  const result = await tool({
    maxOutputBytes: 10,
    body: () => ({ id: 'x'.repeat(20) }),
  }).binding.invoke({ text: 'a' }, ctx());
  assert.equal(result.outcome.kind, 'unknown');
});

test('AGT-131 AGT-158 a tool takes 1024 input bytes unless it says otherwise', async () => {
  const { binding, state } = tool({ body: appliedWith('x') });
  const text = (bytes: number) => ({ text: 'a'.repeat(bytes - 11) });
  const within = await binding.invoke(text(1024), ctx());
  assert.equal(within.outcome.kind, 'ok');
  const over = await binding.invoke(text(1025), ctx());
  assert.deepEqual(over.outcome, {
    kind: 'recoverable',
    code: 'input-too-large',
  });
  assert.equal(state.runs, 1);
});

test('AGT-158 AGT-186 an output may be exactly the limit, 4096 bytes unless the tool says otherwise', async () => {
  const isShown = async (bytes: number, maxOutputBytes?: number) => {
    const result = await tool({
      ...(maxOutputBytes === undefined ? {} : { maxOutputBytes }),
      body: appliedWith('a'.repeat(bytes - 9)),
    }).binding.invoke({ text: 'a' }, ctx());
    assert.equal(result.outcome.kind, 'ok');
    const output: unknown = Reflect.get(result.outcome, 'output');
    return typeof Reflect.get(Object(output), 'id') === 'string';
  };
  assert.equal(await isShown(4096), true);
  assert.equal(await isShown(4097), false);
  assert.equal(await isShown(20, 20), true);
  assert.equal(await isShown(21, 20), false);
});
