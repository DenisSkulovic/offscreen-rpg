// Specification: settlement of a sent call from the supplier's evidence (MEX-7, MEX-13 to MEX-16, MEX-27),
// through the real call path with the database scripted and Usage faked where the code calls it.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runModelCall } from '../../src/call.js';
import {
  ANSWER_RESULT,
  ATTEMPT,
  callRow,
  clearanceOf,
  field,
  issued,
  qualified,
  scenario,
  sentOutcome,
  unqualified,
} from './harness.js';

const settlingRow = () =>
  callRow({ state: 'reserved', usageAttemptId: ATTEMPT });

describe('what the evidence reports to Usage', () => {
  it('MEX-13 a qualified charge with exactly one effect id is reported as charged with its token measurements', async (t) => {
    const s = await scenario(t, { world: { row: settlingRow() } });
    await runModelCall(s.deps, s.input);
    assert.deepEqual(s.usage.inputsOf('settleAttempt'), [
      {
        attemptId: ATTEMPT,
        outcome: {
          kind: 'charged',
          costUsd: '0.000123',
          effectId: 'gen-1',
          measurements: { input_tokens: 4, output_tokens: 3 },
        },
      },
    ]);
  });

  it('MEX-13 anything else is reported as unknown, never as zero', async (t) => {
    const cases = [
      {
        evidence: unqualified(['gen-1']),
        expected: [{ kind: 'unknown', effectId: 'gen-1' }],
      },
      { evidence: unqualified(), expected: [{ kind: 'unknown' }] },
      { evidence: null, expected: [{ kind: 'unknown' }] },
      {
        evidence: qualified(['gen-1', 'gen-2']),
        expected: [
          { kind: 'unknown', effectId: 'gen-1' },
          { kind: 'unknown', effectId: 'gen-2' },
        ],
      },
    ];
    for (const { evidence, expected } of cases) {
      const s = await scenario(t, {
        world: { row: settlingRow() },
        script: {
          outcome:
            evidence === null
              ? {
                  result: ANSWER_RESULT,
                  possiblySent: true,
                  cleanup: 'confirmed',
                }
              : sentOutcome({ evidence }),
        },
        usage: {
          attemptClearance: () => Promise.resolve(clearanceOf('flagged')),
        },
      });
      const result = await runModelCall(s.deps, s.input);
      assert.deepEqual(result, { kind: 'held' });
      assert.deepEqual(
        s.usage
          .inputsOf('settleAttempt')
          .map((input) => field(input, 'outcome')),
        expected,
      );
    }
  });

  it('MEX-14 two different effect ids leave the charge unresolved and the call held, with its evidence kept', async (t) => {
    const s = await scenario(t, {
      world: { row: settlingRow() },
      script: {
        outcome: sentOutcome({ evidence: qualified(['gen-1', 'gen-2']) }),
      },
      usage: {
        settleAttempt: () => Promise.resolve({ status: 'held', flags: [] }),
        attemptClearance: () => Promise.resolve(clearanceOf('flagged')),
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
    const update = issued(s.statements, 'update "model_call"').at(-1);
    assert.ok(update?.values.includes('held'));
    assert.equal(issued(s.statements, 'insert into "stored_text"').length, 0);
  });

  it('MEX-27 a report Usage refuses leaves the call held without asking whether it is clear', async (t) => {
    const s = await scenario(t, {
      world: { row: settlingRow() },
      usage: {
        settleAttempt: () =>
          Promise.resolve({ status: 'denied', reason: 'not_authorized' }),
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
    assert.deepEqual(s.usage.inputsOf('attemptClearance'), []);
  });
});

describe('which results are kept', () => {
  it('MEX-15 MEX-16 an answer with confirmed cleanup and qualified evidence is stored and returned once Usage reports the attempt clear', async (t) => {
    const s = await scenario(t, { world: { row: settlingRow() } });
    const result = await runModelCall(s.deps, s.input);
    assert.equal(result.kind, 'accepted');
    assert.equal(result.resultText, JSON.stringify(sentOutcome().result));
    assert.match(result.digest, /^[0-9a-f]{64}$/);
    const update = issued(s.statements, 'update "model_call"').at(-1);
    assert.ok(update?.values.includes('accepted'));
    assert.ok(update?.values.includes(result.digest));
    assert.equal(issued(s.statements, 'insert into "stored_text"').length, 1);
  });

  it('MEX-15 MEX-16 a result is stored only when Usage reports the exact attempt clear; otherwise the call is held', async (t) => {
    for (const status of ['pending', 'flagged'] as const) {
      const s = await scenario(t, {
        world: { row: settlingRow() },
        usage: { attemptClearance: () => Promise.resolve(clearanceOf(status)) },
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
      assert.equal(issued(s.statements, 'insert into "stored_text"').length, 0);
    }
  });

  it('MEX-15 a sent call whose result is not usable is still settled, and fails as model_failure', async (t) => {
    const unusable = [
      sentOutcome({ cleanup: 'unconfirmed' }),
      sentOutcome({ result: { kind: 'failed', code: 'bad' } }),
      sentOutcome({ evidence: unqualified(['gen-1']) }),
    ];
    for (const outcome of unusable) {
      const s = await scenario(t, {
        world: { row: settlingRow() },
        script: { outcome },
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), {
        kind: 'failed',
        reason: 'model_failure',
      });
      assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
      assert.ok(
        issued(s.statements, 'update "model_call"')
          .at(-1)
          ?.values.includes('settled'),
      );
      assert.equal(issued(s.statements, 'insert into "stored_text"').length, 0);
    }
  });

  it('MEX-15 a cancellation during the send settles the call and hands the proposals back unused', async (t) => {
    const controller = new AbortController();
    const proposals = {
      kind: 'proposals' as const,
      calls: [{ toolCallId: 'c1', toolName: 'look', input: { a: 1 } }],
      responseMessages: [],
    };
    const s = await scenario(t, {
      world: { row: settlingRow() },
      script: {
        outcome: sentOutcome({ result: proposals }),
        during: () => {
          controller.abort();
        },
      },
      input: {
        request: {
          maxOutputTokens: 100,
          instructions: 'x',
          messages: [],
          toolChoice: 'none',
          abortSignal: controller.signal,
        },
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
      unusedCalls: [{ toolCallId: 'c1', toolName: 'look', input: { a: 1 } }],
    });
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
    assert.equal(issued(s.statements, 'insert into "stored_text"').length, 0);
  });

  it('MEX-7 MEX-15 admit is read again in the settlement transaction: false settles the call as cancelled and keeps no result', async (t) => {
    let asked = 0;
    const s = await scenario(t, {
      world: { row: settlingRow() },
      input: { admit: () => Promise.resolve(++asked === 1) },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
    });
    assert.equal(asked, 2);
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
    assert.equal(issued(s.statements, 'insert into "stored_text"').length, 0);
  });

  it('MEX-15 MEX-25 a scope erased by settlement still settles the call and keeps no result', async (t) => {
    const s = await scenario(t, {
      world: { row: settlingRow(), erased: true },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
    });
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
  });

  it('MEX-16 a row another run already moved is read back instead of being overwritten', async (t) => {
    const s = await scenario(t, {
      world: { row: settlingRow(), updateMoves: false },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
  });
});
