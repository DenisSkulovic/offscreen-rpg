import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import {
  bindLocalTool,
  createLocalToolInvoker,
} from '../../dist/tools/local-tool.js';
import { createEditingTools } from '../fixtures/local-tools/editing.mjs';
import { createResearchTools } from '../fixtures/local-tools/research.mjs';

const ctx = (
  signal = new AbortController().signal,
  effectKey = 'effect-1',
) => ({ effectKey, signal });
const newScope = (ids) => ({
  active: true,
  editableIds: new Set(ids),
  visibleIds: new Set(ids),
});
const edit = (recordId, expectedRevision, label) => ({
  recordId,
  expectedRevision,
  label,
});
const editing = (options, scope = newScope(['r1'])) => {
  const fx = createEditingTools(
    scope,
    'r1',
    { r1: { label: 'old', revision: 1 } },
    options,
  );
  return { ...fx, scope, replace: fx.bindings[1], read: fx.bindings[0] };
};
const records = new Map([
  ['a', { title: 'alpha', excerpt: 'first' }],
  ['b', { title: 'beta', excerpt: 'second' }],
]);

test('definitions are schema-only: no execute, frozen, same map derived from bindings', () => {
  const { bindings } = createResearchTools(newScope(['a']), records);
  const ed = editing().bindings;
  const invoker = createLocalToolInvoker([...bindings, ...ed]);
  assert.deepEqual(Object.keys(invoker.definitions), [
    'read_record_v1',
    'search_records_v1',
    'read_editable_v1',
    'replace_label_v1',
  ]);
  for (const definition of Object.values(invoker.definitions)) {
    assert.equal('execute' in definition, false);
    assert.ok(Object.isFrozen(definition));
    assert.ok(definition.inputSchema);
  }
});

test('construction refuses duplicates, unsafe names and non-strict input schemas', () => {
  const { bindings } = createResearchTools(newScope(['a']), records);
  assert.throws(
    () => createLocalToolInvoker([bindings[0], bindings[0]]),
    /duplicate/,
  );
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
  assert.throws(() => make('__proto__', z.strictObject({})), /name/);
  assert.throws(() => make('constructor', z.strictObject({})), /name/);
  assert.throws(() => make('Bad Name', z.strictObject({})), /name/);
  assert.throws(() => make('loose_v1', z.object({})), /strict/);
});

test('unknown name, extra field, oversize UTF-8, unsafe and duplicate keys are refused before the operation', async () => {
  const fx = editing();
  const invoker = createLocalToolInvoker(fx.bindings);
  const good = edit('r1', 1, 'new');
  assert.deepEqual((await invoker.invoke('nope_v1', good, ctx())).outcome, {
    kind: 'recoverable',
    code: 'unknown-tool',
  });
  assert.equal(
    (await invoker.invoke('constructor', good, ctx())).outcome.code,
    'unknown-tool',
  );
  const refused = [
    await fx.replace.invoke({ ...good, extra: 1 }, ctx()),
    await fx.replace.invoke(edit('r1', 1, '€'.repeat(120)), ctx()), // 120 chars (schema ok) = 360 bytes > 256
    await fx.replace.invoke(
      JSON.parse(
        '{"recordId":"r1","expectedRevision":1,"label":"x","__proto__":{}}',
      ),
      ctx(),
    ),
    await fx.replace.invoke({ ...good, constructor: 'x' }, ctx()),
    await fx.replace.invokeText(
      '{"recordId":"r1","expectedRevision":1,"label":"x","label":"y"}',
      ctx(),
    ),
    await fx.replace.invokeText(
      '{"recordId":"r1","expectedRevision":1,"label":"x","__proto__":{"a":1}}',
      ctx(),
    ),
    await fx.replace.invokeText('{not json', ctx()),
  ];
  for (const result of refused) {
    assert.equal(result.outcome.kind, 'recoverable');
    assert.equal(result.disposition.kind, 'known-no-effect');
  }
  assert.equal(refused[1].outcome.code, 'input-too-large');
  assert.equal(refused[4].outcome.detail, 'duplicate-key');
  assert.equal(fx.counters.writes, 0);
  assert.equal(fx.slot.bound, undefined);
  // valid text still passes through the same path
  const ok = await fx.replace.invokeText(JSON.stringify(good), ctx());
  assert.equal(ok.outcome.kind, 'ok');
});

test('per-call authorization recheck: revoked scope is denied with effect none and binds no slot', async () => {
  const fx = editing();
  fx.scope.active = false;
  const result = await fx.replace.invoke(edit('r1', 1, 'new'), ctx());
  assert.deepEqual(result.outcome, {
    kind: 'denied',
    code: 'authorization-revoked',
    effect: 'none',
  });
  assert.equal(fx.counters.writes, 0);
  assert.equal(fx.slot.bound, undefined);
  // revoke between read calls
  const scope = newScope(['a']);
  const r2 = createResearchTools(scope, records);
  assert.equal(
    (await r2.bindings[0].invoke({ id: 'a' }, ctx())).outcome.kind,
    'ok',
  );
  scope.active = false;
  assert.deepEqual((await r2.bindings[0].invoke({ id: 'a' }, ctx())).outcome, {
    kind: 'denied',
    code: 'authorization-revoked',
    effect: 'none',
  });
});

test('absent and unauthorized objects return the identical not-available shape', async () => {
  const { bindings } = createResearchTools(newScope(['a']), records); // b exists but is not visible
  const absent = await bindings[0].invoke({ id: 'zzz' }, ctx());
  const hidden = await bindings[0].invoke({ id: 'b' }, ctx());
  assert.deepEqual(absent, hidden);
  assert.deepEqual(absent.outcome, {
    kind: 'recoverable',
    code: 'not-available',
  });
  const fx = editing();
  const a = await fx.read.invoke({ recordId: 'ghost' }, ctx());
  const h = await createEditingTools(newScope([]), 'r1', {
    r1: { label: 'old', revision: 1 },
  }).bindings[0].invoke({ recordId: 'r1' }, ctx());
  assert.deepEqual(a, h);
  assert.deepEqual(
    (await fx.replace.invoke(edit('ghost', 1, 'x'), ctx())).outcome,
    { kind: 'recoverable', code: 'not-available' },
  );
});

test('research reads: search applies its limit and projects only declared fields', async () => {
  const { bindings } = createResearchTools(newScope(['a', 'b']), records);
  const hits = await bindings[1].invoke({ query: 'a', limit: 1 }, ctx());
  assert.deepEqual(hits.outcome, {
    kind: 'ok',
    output: { hits: [{ id: 'a', title: 'alpha' }] },
  });
  assert.equal(
    (await bindings[1].invoke({ query: 'a', limit: 6 }, ctx())).outcome.code,
    'invalid-input',
  );
});

test('stale revision is recoverable, leaves the slot unbound, and the retry commits once under one intent', async () => {
  const fx = editing();
  const stale = await fx.replace.invoke(
    edit('r1', 0, 'new'),
    ctx(undefined, 'call-1'),
  );
  assert.deepEqual(stale.outcome, {
    kind: 'recoverable',
    code: 'stale-revision',
  });
  assert.equal(fx.slot.bound, undefined);
  assert.equal(fx.counters.writes, 0);
  const retry = await fx.replace.invoke(
    edit('r1', 1, 'new'),
    ctx(undefined, 'call-2'),
  );
  assert.deepEqual(retry.outcome, {
    kind: 'ok',
    output: { recordId: 'r1', revision: 2, label: 'new' },
  });
  assert.equal(retry.disposition.kind, 'known-applied');
  assert.equal(fx.counters.writes, 1);
  assert.equal(fx.slot.intentId, 'intent:r1');
});

test('same slot, identical facts after an applied effect is readback only; different facts conflict', async () => {
  const fx = editing();
  const first = await fx.replace.invoke(
    edit('r1', 1, 'new'),
    ctx(undefined, 'call-1'),
  );
  const again = await fx.replace.invoke(
    edit('r1', 1, 'new'),
    ctx(undefined, 'call-2'),
  );
  assert.deepEqual(again.outcome, first.outcome);
  assert.equal(fx.counters.writes, 1);
  const conflict = await fx.replace.invoke(
    edit('r1', 1, 'other'),
    ctx(undefined, 'call-3'),
  );
  assert.deepEqual(conflict.outcome, {
    kind: 'recoverable',
    code: 'slot-conflict',
  });
  assert.equal(fx.counters.writes, 1);
  assert.equal(fx.records.get('r1').label, 'new');
});

test('commit then lost acknowledgement is unknown with a recovery reference and the slot stays held', async () => {
  const fx = editing({ loseAck: true });
  const lost = await fx.replace.invoke(
    edit('r1', 1, 'new'),
    ctx(undefined, 'call-1'),
  );
  assert.deepEqual(lost.outcome, {
    kind: 'unknown',
    recoveryRef: 'recover:intent:r1',
  });
  assert.equal(fx.counters.writes, 1);
  assert.equal(fx.slot.bound.state, 'unknown');
  const different = await fx.replace.invoke(
    edit('r1', 2, 'other'),
    ctx(undefined, 'call-2'),
  );
  assert.deepEqual(different.outcome, {
    kind: 'recoverable',
    code: 'slot-conflict',
  });
  const same = await fx.replace.invoke(
    edit('r1', 1, 'new'),
    ctx(undefined, 'call-3'),
  );
  assert.deepEqual(same.outcome, {
    kind: 'unknown',
    recoveryRef: 'recover:intent:r1',
  });
  assert.equal(fx.counters.writes, 1);
});

test('projection failure after commit is failed with effect applied and keeps the receipt fact', async () => {
  const fx = editing({ corruptProjection: true });
  const result = await fx.replace.invoke(edit('r1', 1, 'new'), ctx());
  assert.deepEqual(result.outcome, {
    kind: 'failed',
    code: 'projection-failed',
    effect: 'applied',
  });
  assert.deepEqual(result.disposition, {
    kind: 'known-applied',
    receiptRef: 'receipt:intent:r1',
  });
  assert.equal(fx.counters.writes, 1);
});

test('abort before start is cancelled/none; abort after commit is cancelled/applied', async () => {
  const before = new AbortController();
  before.abort();
  const fx = editing();
  assert.deepEqual(
    (await fx.replace.invoke(edit('r1', 1, 'new'), ctx(before.signal))).outcome,
    { kind: 'cancelled', effect: 'none' },
  );
  assert.equal(fx.counters.writes, 0);
  const controller = new AbortController();
  const fx2 = editing({ afterCommit: () => controller.abort() });
  const after = await fx2.replace.invoke(
    edit('r1', 1, 'new'),
    ctx(controller.signal),
  );
  assert.deepEqual(after.outcome, { kind: 'cancelled', effect: 'applied' });
  assert.equal(fx2.counters.writes, 1);
});

test('an unknown error is never classified as known no-effect', async () => {
  const op = (behavior) =>
    bindLocalTool(
      {
        name: 'probe_v1',
        description: 'x',
        kind: 'write',
        inputSchema: z.strictObject({}),
        outputSchema: z.strictObject({}),
      },
      async (_i, _s, observe) => behavior(observe),
    );
  const unobservedThrow = await op(() => {
    throw new Error('boom');
  }).invoke({}, ctx());
  assert.deepEqual(unobservedThrow.outcome, {
    kind: 'unknown',
    recoveryRef: 'effect-1',
  });
  const unobservedReturn = await op(() => ({})).invoke({}, ctx());
  assert.equal(unobservedReturn.outcome.kind, 'unknown');
  const uncertain = await op((observe) => {
    observe({ kind: 'unresolved' });
    observe({ kind: 'known-no-effect' });
    throw new Error('x');
  }).invoke({}, ctx());
  assert.equal(uncertain.outcome.kind, 'unknown'); // no-effect never downgrades uncertainty
  const applied = await op((observe) => {
    observe({ kind: 'known-applied', receiptRef: 'r' });
    observe({ kind: 'known-no-effect' });
    throw new Error('x');
  }).invoke({}, ctx());
  assert.deepEqual(applied.outcome, {
    kind: 'failed',
    code: 'operation-error',
    effect: 'applied',
  });
  const knownNone = await op((observe) => {
    observe({ kind: 'known-no-effect' });
    throw new Error('x');
  }).invoke({}, ctx());
  assert.deepEqual(knownNone.outcome, {
    kind: 'failed',
    code: 'operation-error',
    effect: 'none',
  });
});
