// Specification: replay and recovery of a call from its record (MEX-17 to MEX-20), through the real
// code with the database scripted and Usage faked where the code calls it.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runModelCall } from '../../src/call.js';
import {
  everyCallAccepted,
  settleOpenCalls,
  settleOpenCallsIn,
} from '../../src/recovery.js';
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
  seededAttempt,
  issued,
  refusal,
  scenario,
  scopeOf,
} from './harness.js';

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
  it('MEX-17 an accepted call returns its committed result and never sends, reserves or charges again', async () => {
    const s = await scenario({
      world: { row: acceptedRow(), resultText: { text: STORED } },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'accepted',
      callId: acceptedRow().id,
      digest: DIGEST,
      resultText: STORED,
    });
    assert.deepEqual(s.usage.calls, []);
    assert.equal(s.seen.invoked, 0);
    assert.equal(issued(s.statements, 'insert').length, 0);
  });

  it('MEX-17 an accepted call whose result is erased or missing is held', async () => {
    const cases = [
      { row: acceptedRow(), resultText: { text: STORED, erased: true } },
      { row: acceptedRow(), resultText: undefined },
      { row: acceptedRow({ resultTextId: null }), resultText: undefined },
    ];
    for (const world of cases) {
      const s = await scenario({ world });
      assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
      assert.equal(s.seen.invoked, 0);
    }
  });

  it('MEX-17 MEX-27 a call that may have been sent is settled at its reservation and fails; a released one is released', async () => {
    for (const [state, expected, settled] of [
      [
        'authorized',
        { kind: 'failed', reason: 'model_failure' },
        [{ costUsd: '0.001000000000', basis: 'estimated', effectId: null }],
      ],
      ['released', { kind: 'released' }, []],
    ] as const) {
      const s = await scenario({
        world: {
          row: callRow({ state: 'authorized', usageAttemptId: ATTEMPT }),
          attempts: [seededAttempt({ state })],
        },
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), expected);
      assert.equal(s.seen.invoked, 0);
      assert.deepEqual(
        s.usage.inputsOf('settleAttempt').map(({ outcome }) => outcome),
        settled,
      );
    }
  });

  it('MEX-17 MEX-20 a settlement of an open call that is not acknowledged throws ModelCallUnacknowledged', async () => {
    const s = await scenario({
      world: {
        row: callRow({ state: 'authorized', usageAttemptId: ATTEMPT }),
        failing: new Map([['commit', new Error('lost')]]),
      },
    });
    await assert.rejects(
      runModelCall(s.deps, s.input),
      ModelCallUnacknowledged,
    );
  });

  it('MEX-17 a settled call replays as failed and a released one as released, and none sends', async () => {
    const cases = [
      ['settled', { kind: 'failed', reason: 'model_failure' }],
      ['released', { kind: 'released' }],
    ] as const;
    for (const [state, expected] of cases) {
      const s = await scenario({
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
      usage: s.deps.usage,
      operationId: OPERATION,
      execution: s.input.execution,
      scope: scopeOf(s.events),
    });

  it('MEX-18 an authorized call whose attempt is clear is settled and a released one is released, with nothing sent', async () => {
    const settled = callRow({
      id: '00000000-0000-4000-8000-0000000000c2',
      state: 'authorized',
      reservationKey: 'k/settled',
    });
    const released = callRow({
      id: '00000000-0000-4000-8000-0000000000c3',
      state: 'authorized',
      reservationKey: 'k/released',
    });
    const s = await scenario({
      world: {
        calls: [settled, released],
        attempts: [
          seededAttempt({ attemptKey: 'k/settled', state: 'settled' }),
          seededAttempt({ attemptKey: 'k/released', state: 'released' }),
        ],
      },
    });
    await recover(s);
    const states = issued(s.statements, 'update "model_call"').map(
      ({ values }) => values[0],
    );
    assert.deepEqual(states, ['settled', 'released']);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-18 MEX-27 an attempt still authorized is settled at its reservation, estimated', async () => {
    const s = await scenario({
      world: { calls: [callRow({ state: 'authorized' })] },
    });
    await recover(s);
    assert.deepEqual(s.usage.inputsOf('settleAttempt'), [
      {
        attemptId: ATTEMPT,
        outcome: {
          costUsd: '0.001000000000',
          basis: 'estimated',
          effectId: null,
        },
      },
    ]);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-18 a consumer resolves the open calls inside its own finance transaction', async () => {
    const s = await scenario({
      world: { calls: [callRow({ state: 'authorized' })] },
    });
    const { db, usage } = s.deps;
    const committed = await usage.financeTransaction(db, (tx, fin) =>
      settleOpenCallsIn(tx, fin, {
        usage,
        operationId: OPERATION,
        execution: s.input.execution,
        scope: scopeOf(s.events),
      }),
    );
    assert.deepEqual(committed, { status: 'committed', value: undefined });
    assert.equal(issued(s.statements, 'begin').length, 1);
    assert.equal(issued(s.statements, 'update "model_call"').length, 1);
  });

  it('MEX-18 an attempt Usage does not have or does not settle is an error that changes nothing', async () => {
    for (const [name, answer] of [
      ['attemptClearance', { status: 'absent' as const }],
      ['attemptClearance', refusal('invalid_input')],
      ['settleAttempt', refusal('invalid_input')],
    ] as const) {
      const s = await scenario({
        world: { calls: [callRow({ state: 'authorized' })] },
        tell: (u) => {
          u.answer(name, answer);
        },
      });
      await assert.rejects(recover(s), /not settled/);
      assert.equal(issued(s.statements, 'update "model_call"').length, 0);
    }
  });

  it('MEX-18 calls that are not open are left alone', async () => {
    const states = [
      'recorded',
      'reserved',
      'accepted',
      'settled',
      'released',
    ] as const;
    const s = await scenario({
      world: { calls: states.map((state) => callRow({ state })) },
    });
    await recover(s);
    assert.deepEqual(s.usage.calls, []);
  });

  it('MEX-3 MEX-18 a call of another scope throws before any lock or write', async () => {
    const s = await scenario({
      world: {
        calls: [callRow({ scopeId: '00000000-0000-4000-8000-0000000000b2' })],
      },
    });
    await assert.rejects(recover(s), ScopeMismatch);
    assert.deepEqual(s.events, []);
  });

  it('MEX-19 every call is accepted only when each call of the operation holds its accepted result', async () => {
    const cases = [
      [['accepted', 'accepted'], true],
      [['accepted', 'authorized'], false],
      [[], true],
    ] as const;
    for (const [states, expected] of cases) {
      const s = await scenario({
        world: { calls: states.map((state) => callRow({ state })) },
      });
      assert.equal(await everyCallAccepted(s.deps.db, OPERATION), expected);
    }
  });
});
