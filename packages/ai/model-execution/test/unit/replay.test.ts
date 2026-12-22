// Specification: replay and recovery of a call from its record (MEX-17 to MEX-20), through the real
// code with the database scripted and Usage faked where the code calls it.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runModelCall } from '../../src/call.js';
import { financeTransaction } from '@offscreen/usage/composition';
import * as recovery from '../../src/recovery.js';
import {
  ModelCallUnacknowledged,
  ScopeMismatch,
  type Row,
} from '../../src/types.js';
import {
  ATTEMPT,
  OPERATION,
  RESULT_TEXT,
  callRow,
  clearanceOf,
  clear,
  issued,
  scenario,
  scopeOf,
} from './harness.js';

const { everyCallAccepted, settleOpenCalls } = recovery;

const isResolution = (
  value: unknown,
): value is (...args: unknown[]) => Promise<{ readonly known: boolean }> =>
  typeof value === 'function';

const DIGEST = 'a'.repeat(64);
const acceptedRow = (over: Partial<Row> = {}) =>
  callRow({
    state: 'accepted',
    usageAttemptId: ATTEMPT,
    resultTextId: RESULT_TEXT,
    resultDigest: DIGEST,
    ...over,
  });
const STORED = JSON.stringify({ kind: 'answer', responseMessages: [] });

describe('replay', () => {
  it('MEX-17 an accepted call returns its committed result and never sends, reserves or charges again', async (t) => {
    const s = await scenario(t, {
      world: { row: acceptedRow(), resultText: { text: STORED } },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'accepted',
      callId: acceptedRow().id,
      digest: DIGEST,
      resultText: STORED,
    });
    assert.deepEqual(
      s.usage.calls.map(({ name }) => name),
      ['attemptClearance'],
    );
    assert.equal(s.seen.invoked, 0);
    assert.equal(issued(s.statements, 'insert').length, 0);
  });

  it('MEX-17 an accepted call whose result is erased, missing or no longer delivered is held', async (t) => {
    const cases = [
      { row: acceptedRow(), resultText: { text: STORED, erased: true } },
      { row: acceptedRow(), resultText: undefined },
      { row: acceptedRow({ resultTextId: null }), resultText: undefined },
      {
        row: acceptedRow(),
        resultText: { text: STORED },
        stillDelivered: false,
      },
    ];
    for (const world of cases) {
      const s = await scenario(t, { world });
      assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
      assert.equal(s.seen.invoked, 0);
    }
  });

  it('MEX-17 an accepted call whose attempt Usage does not report clear is held', async (t) => {
    const s = await scenario(t, {
      world: { row: acceptedRow(), resultText: { text: STORED } },
      usage: {
        attemptClearance: () => Promise.resolve(clearanceOf('flagged')),
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
  });

  it('MEX-17 MEX-20 a delivery check Usage does not acknowledge throws ModelCallUnacknowledged', async (t) => {
    const s = await scenario(t, {
      world: {
        row: acceptedRow(),
        resultText: { text: STORED },
        failing: new Map([['commit', new Error('lost')]]),
      },
    });
    await assert.rejects(
      runModelCall(s.deps, s.input),
      ModelCallUnacknowledged,
    );
  });

  it('MEX-17 a settled call replays as failed and a released one as released, and none sends', async (t) => {
    const cases = [
      ['settled', { kind: 'failed', reason: 'model_failure' }],
      ['released', { kind: 'released' }],
    ] as const;
    for (const [state, expected] of cases) {
      const s = await scenario(t, {
        world: {
          row: callRow({ state, usageAttemptId: ATTEMPT }),
          updateMoves: false,
        },
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), expected);
      assert.equal(s.seen.invoked, 0);
      assert.deepEqual(s.usage.inputsOf('reserveAttempt'), []);
    }
  });
});

describe('recovery', () => {
  const recover = (s: Awaited<ReturnType<typeof scenario>>) =>
    settleOpenCalls(s.deps.db, {
      operationId: OPERATION,
      execution: s.input.execution,
      scope: scopeOf(s.events),
    });

  it('MEX-18 an authorized call whose attempt is clear is settled and a released one is released, with nothing sent', async (t) => {
    const settled = callRow({
      id: '00000000-0000-4000-8000-0000000000c2',
      state: 'authorized',
      reservationKey: 'k/settled',
    });
    const released = callRow({
      id: '00000000-0000-4000-8000-0000000000c3',
      state: 'held',
      reservationKey: 'k/released',
    });
    const s = await scenario(t, {
      world: { calls: [settled, released] },
      usage: {
        attemptClearance: (_tx, _fin, input) =>
          Promise.resolve(
            input.attemptKey === 'k/released'
              ? { ...clearanceOf('pending'), state: 'released' }
              : clear,
          ),
      },
    });
    assert.equal(await recover(s), true);
    const states = issued(s.statements, 'update "model_call"').map(
      ({ values }) => values[0],
    );
    assert.deepEqual(states, ['settled', 'released']);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-18 MEX-27 an attempt still authorized is settled at its reservation, estimated', async (t) => {
    let asked = 0;
    const s = await scenario(t, {
      world: { calls: [callRow({ state: 'authorized' })] },
      usage: {
        attemptClearance: () =>
          Promise.resolve((asked += 1) === 1 ? clearanceOf('pending') : clear),
      },
    });
    assert.equal(await recover(s), true);
    assert.deepEqual(s.usage.inputsOf('settleAttempt'), [
      {
        attemptId: ATTEMPT,
        outcome: {
          kind: 'charged',
          costUsd: '0.001000000000',
          basis: 'estimated',
          effectId: null,
        },
      },
    ]);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-18 a consumer resolves the open calls inside its own finance transaction', async (t) => {
    const s = await scenario(t, {
      world: { calls: [callRow({ state: 'authorized' })] },
    });
    const committed = await financeTransaction(s.deps.db, async (tx, fin) => {
      const settleIn: unknown = Reflect.get(recovery, 'settleOpenCallsIn');
      assert.ok(isResolution(settleIn), 'no settleOpenCallsIn');
      const resolved = await settleIn(tx, fin, {
        operationId: OPERATION,
        execution: s.input.execution,
        scope: scopeOf(s.events),
      });
      return resolved.known;
    });
    assert.deepEqual(committed, { status: 'committed', value: true });
    assert.equal(issued(s.statements, 'begin').length, 1);
    assert.equal(issued(s.statements, 'update "model_call"').length, 1);
  });

  it('MEX-18 a call stays held while Usage flags it or cannot say, and the pass reports it', async (t) => {
    for (const answer of [
      { ...clearanceOf('flagged'), state: 'settled' as const },
      { status: 'absent' as const },
      { status: 'denied' as const, reason: 'invalid_input' as const },
    ]) {
      const s = await scenario(t, {
        world: { calls: [callRow({ state: 'held' })] },
        usage: { attemptClearance: () => Promise.resolve(answer) },
      });
      assert.equal(await recover(s), false);
      assert.equal(issued(s.statements, 'update "model_call"').length, 0);
    }
  });

  it('MEX-18 calls that are not open are left alone and a pass over them is known', async (t) => {
    const states = [
      'recorded',
      'reserved',
      'accepted',
      'settled',
      'released',
    ] as const;
    const s = await scenario(t, {
      world: { calls: states.map((state) => callRow({ state })) },
    });
    assert.equal(await recover(s), true);
    assert.deepEqual(s.usage.calls, []);
  });

  it('MEX-3 MEX-18 a call of another scope throws before any lock or write', async (t) => {
    const s = await scenario(t, {
      world: {
        calls: [callRow({ scopeId: '00000000-0000-4000-8000-0000000000b2' })],
      },
    });
    await assert.rejects(recover(s), ScopeMismatch);
    assert.deepEqual(s.events, []);
  });

  it('MEX-19 every call is accepted only when each call of the operation holds its accepted result', async (t) => {
    const cases = [
      [['accepted', 'accepted'], true],
      [['accepted', 'held'], false],
      [[], true],
    ] as const;
    for (const [states, expected] of cases) {
      const s = await scenario(t, {
        world: { calls: states.map((state) => callRow({ state })) },
      });
      assert.equal(await everyCallAccepted(s.deps.db, OPERATION), expected);
    }
  });
});
