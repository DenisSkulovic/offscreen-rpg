// Specification of what a turn knows of its tool effects (AGT-16 to AGT-20, AGT-44, AGT-184, AGT-185).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { LIMITS, descriptor, ok, read } from '../../test/fixtures/turn.js';
import type { ToolOutcome } from '../ports/ports.types.js';
import { EffectsState } from './effects.state.js';

const effects = (limits: Partial<typeof LIMITS> = {}) =>
  new EffectsState('turn-9', { ...LIMITS, ...limits }, [
    descriptor('reads'),
    descriptor('writes', 'write'),
  ]);
/** A JSON string of exactly `bytes` serialized bytes. */
const sized = (bytes: number) => ok('x'.repeat(bytes - 2));

test('AGT-44 the call with ordinal n has effect key <turnId>:e<n>', () => {
  assert.equal(effects().key(0), 'turn-9:e0');
  assert.equal(effects().key(12), 'turn-9:e12');
});

test('AGT-19 the proposed calls that never reached the port are listed with their keys, in the order proposed', () => {
  const state = effects();
  const first = [read('c1', 'A'), read('c2', 'B'), read('c3', 'C')] as const;
  state.propose('turn-9:s1', first);
  state.propose('turn-9:s2', [null]);
  state.reach(first[1]);
  assert.deepEqual(state.record().notInvoked, [
    { key: 'turn-9:s1:c0', toolName: 'read_doc', input: { key: 'A' } },
    { key: 'turn-9:s1:c2', toolName: 'read_doc', input: { key: 'C' } },
    { key: 'turn-9:s2:c0', toolName: '', input: undefined },
  ]);
});

test('AGT-16 AGT-20 each outcome stops the turn or not, and lists what it applied', () => {
  const cases: [ToolOutcome, string | undefined, string[], string[]][] = [
    [{ kind: 'recoverable', code: 'x' }, undefined, [], []],
    [{ kind: 'denied', code: 'x', effect: 'none' }, 'effect-denied', [], []],
    [
      { kind: 'denied', code: 'x', effect: 'applied' },
      'effect-denied',
      ['turn-9:e3'],
      [],
    ],
    [{ kind: 'failed', code: 'x', effect: 'none' }, 'effect-failed', [], []],
    [
      { kind: 'failed', code: 'x', effect: 'applied' },
      'effect-failed',
      ['turn-9:e3'],
      [],
    ],
    [{ kind: 'cancelled', effect: 'none' }, 'cancelled', [], []],
    [{ kind: 'cancelled', effect: 'applied' }, 'cancelled', ['turn-9:e3'], []],
    [{ kind: 'unknown', recoveryRef: 'r-1' }, 'unknown-effect', [], ['r-1']],
  ];
  for (const [outcome, stop, applied, unresolved] of cases) {
    const state = effects();
    // An outcome that the turn goes on with comes back as it was.
    assert.deepEqual(
      state.settle(outcome, 'writes', 3),
      stop ?? outcome,
      outcome.kind,
    );
    assert.deepEqual(state.record().effects, { applied, unresolved });
  }
});

test('AGT-20 an ok write applied an effect and an ok read did not', () => {
  const state = effects();
  state.settle(ok(), 'reads', 0);
  state.settle(ok(), 'writes', 1);
  assert.deepEqual(state.record().effects.applied, ['turn-9:e1']);
});

/** The code of the note that stands in place of an output, if one does. */
const noted = (settled: ReturnType<EffectsState['settle']>): unknown =>
  Reflect.get(Object(Reflect.get(Object(settled), 'output')), 'code');

test('AGT-17 AGT-184 a result of exactly the per-result limit is shown, and one byte more leaves an ok note', () => {
  const state = effects({ maxToolResultBytes: 10 });
  assert.deepEqual(state.settle(sized(10), 'reads', 0), sized(10));
  const over = state.settle(sized(11), 'reads', 1);
  assert.equal(Reflect.get(Object(over), 'kind'), 'ok');
  assert.equal(noted(over), 'result-too-large');
});

test('AGT-20 AGT-184 a write whose result is too large is listed as applied', () => {
  const state = effects({ maxToolResultBytes: 10 });
  assert.equal(noted(state.settle(sized(11), 'writes', 2)), 'result-too-large');
  assert.deepEqual(state.record().effects.applied, ['turn-9:e2']);
});

test('AGT-185 a result that is no JSON ends the turn', () => {
  const output = { n: 0 };
  Reflect.set(output, 'n', 1n);
  assert.equal(effects().settle(ok(output), 'reads', 0), 'effect-failed');
});

test('AGT-17 the results of a task may reach the cumulative limit, and one that does not fit counts nothing', () => {
  const state = effects({ maxCumulativeToolResultBytes: 30 });
  assert.deepEqual(state.settle(sized(20), 'reads', 0), sized(20));
  assert.equal(noted(state.settle(sized(11), 'reads', 1)), 'result-too-large');
  assert.deepEqual(state.settle(sized(10), 'reads', 2), sized(10));
  assert.equal(noted(state.settle(sized(3), 'reads', 3)), 'result-too-large');
});
