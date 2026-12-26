// Specification of what a turn knows of its tool effects (AGT-16 to AGT-20, AGT-44).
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
    assert.equal(state.settle(outcome, 'writes', 3), stop, outcome.kind);
    assert.deepEqual(state.record().effects, { applied, unresolved });
  }
});

test('AGT-20 an ok write applied an effect and an ok read did not', () => {
  const state = effects();
  state.settle(ok(), 'reads', 0);
  state.settle(ok(), 'writes', 1);
  assert.deepEqual(state.record().effects.applied, ['turn-9:e1']);
});

test('AGT-17 a result of exactly the per-result limit passes and one byte more fails', () => {
  const state = effects({ maxToolResultBytes: 10 });
  assert.equal(state.settle(sized(10), 'reads', 0), undefined);
  assert.equal(state.settle(sized(11), 'reads', 1), 'effect-failed');
});

test('AGT-17 the results of a task may reach the cumulative limit and not pass it', () => {
  const state = effects({ maxCumulativeToolResultBytes: 30 });
  assert.equal(state.settle(sized(20), 'reads', 0), undefined);
  assert.equal(state.settle(sized(10), 'reads', 1), undefined);
  assert.equal(state.settle(sized(3), 'reads', 2), 'effect-failed');
});
