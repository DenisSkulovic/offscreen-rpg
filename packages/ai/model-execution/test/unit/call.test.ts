// Specification: one funded model call through its real code, with the database scripted and Usage
// faked where the code calls it (MEX-1 to MEX-10, MEX-12, MEX-20, MEX-26, MEX-27). Provider-free.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DenyReason } from '@offscreen/usage/composition';
import { runModelCall } from '../../src/call.js';
import { ModelCallUnacknowledged, ScopeMismatch } from '../../src/types.js';
import {
  ATTEMPT,
  CALL_ID,
  LATER,
  NOW,
  callRow,
  captureErrors,
  clearanceOf,
  field,
  issued,
  scenario,
  sentOutcome,
  unsentOutcome,
  SCOPE,
} from './harness.js';

const refusal = (reason: DenyReason) =>
  Promise.resolve({ status: 'denied' as const, reason });
/** What PostgreSQL answers when a lock is not granted in time. */
const lockRefused = () =>
  Object.assign(new Error('lock timeout'), {
    code: '55P03',
    severity: 'ERROR',
  });
const conflict = () => Promise.resolve({ status: 'conflict' as const });

describe('the call and its record', () => {
  it('MEX-1 MEX-2 MEX-5 MEX-8 MEX-13 MEX-16 a first run records, reserves, authorizes, sends once and accepts', async (t) => {
    const s = await scenario(t);
    const result = await runModelCall(s.deps, s.input);
    assert.equal(result.kind, 'accepted');
    assert.deepEqual(
      s.events.filter((e) => e !== 'admit' && e !== 'scope-lock'),
      [
        'insert model_call',
        'finance-lock',
        'usage:reserveAttempt',
        'finance-lock',
        'usage:authorizeAttempt',
        'finance-lock',
        'usage:settleAttempt',
        'usage:attemptClearance',
      ],
    );
    // The input is stored under the scope lock before the row that names it.
    const stored = issued(s.statements, 'insert into "stored_text"');
    assert.equal(stored.length, 2);
    assert.ok(
      s.statements.findIndex((x) =>
        x.text.startsWith('insert into "stored_text"'),
      ) <
        s.statements.findIndex((x) =>
          x.text.startsWith('insert into "model_call"'),
        ),
    );
    assert.ok(
      s.statements
        .find((x) => x.text.startsWith('insert into "model_call"'))
        ?.values.includes(LATER.toISOString()),
    );
    assert.deepEqual(s.usage.inputsOf('reserveAttempt'), [
      {
        operationId: s.input.operationId,
        execution: s.input.execution,
        attemptKey: `model-call/${CALL_ID}/1`,
        source: 'llm',
        provider: 'openrouter',
        item: 'model-a',
        host: 'host-a',
        amountMicrousd: 1_000n,
      },
    ]);
    assert.equal(s.seen.invoked, 1);
    assert.deepEqual(s.seen.permits, [true, false]);
    assert.equal(s.seen.deadlineAt, LATER.getTime());
    assert.equal(
      issued(s.statements, 'update "model_call"')
        .at(-1)
        ?.values.includes('accepted'),
      true,
    );
  });

  it('MEX-2 a call whose input cannot be stored (an erased scope) is cancelled and nothing is reserved or sent', async (t) => {
    const s = await scenario(t, { world: { erased: true } });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
    });
    assert.deepEqual(s.usage.calls, []);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-2 MEX-9 a first run already past its deadline records nothing and fails as deadline', async (t) => {
    const s = await scenario(t, { clock: () => new Date(LATER.getTime() + 1) });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'deadline',
    });
    assert.equal(issued(s.statements, 'insert').length, 0);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-2 MEX-9 a recorded call that reached its stored deadline is not reserved or sent', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow({ deadline: NOW.toISOString() }) },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'deadline',
    });
    assert.deepEqual(s.usage.calls, []);
  });

  it('MEX-3 a call naming another scope for its operation throws before any lock, write or send', async (t) => {
    const s = await scenario(t, {
      world: {
        row: callRow({ scopeId: '00000000-0000-4000-8000-0000000000b2' }),
      },
    });
    await assert.rejects(runModelCall(s.deps, s.input), ScopeMismatch);
    assert.equal(s.statements.length, 1);
    assert.deepEqual(s.events, []);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-3 a row bound to another scope after the first check also throws', async (t) => {
    // The first check finds the caller's scope; the row read finds another run's.
    const s = await scenario(t, {
      world: {
        row: callRow({ scopeId: '00000000-0000-4000-8000-0000000000b2' }),
        bound: '00000000-0000-4000-8000-0000000000b1',
      },
    });
    await assert.rejects(runModelCall(s.deps, s.input), ScopeMismatch);
    assert.deepEqual(s.usage.calls, []);
  });
});

describe('dispatch', () => {
  it('MEX-4 a request whose two serializations differ fails as model_failure before any reservation', async (t) => {
    const s = await scenario(t, {
      script: { outcome: sentOutcome(), unstable: true },
      world: { row: callRow() },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'model_failure',
    });
    assert.deepEqual(s.usage.calls, []);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-5 a route the allocation does not cover ends the call failed, unsent, and is logged as a configuration fault', async (t) => {
    const errors = captureErrors();
    t.after(errors.restore);
    const s = await scenario(t, {
      world: { row: callRow() },
      usage: { reserveAttempt: () => refusal('route_mismatch') },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'model_failure',
    });
    assert.equal(s.seen.invoked, 0);
    assert.match(errors.lines().join('\n'), /configuration fault/);
  });

  it('MEX-5 a replay of an earlier reservation only verifies it and never reserves again', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow({ state: 'reserved', usageAttemptId: ATTEMPT }) },
    });
    await runModelCall(s.deps, s.input);
    const [reserved] = s.usage.inputsOf('reserveAttempt');
    assert.deepEqual(field(reserved, 'expect'), 'existing');
  });

  it('MEX-5 a changed reservation or a conflicting key leaves the call held', async (t) => {
    for (const answer of [() => refusal('reservation_mismatch'), conflict]) {
      const s = await scenario(t, {
        world: { row: callRow() },
        usage: { reserveAttempt: answer },
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
      assert.equal(s.seen.invoked, 0);
    }
  });

  it('MEX-5 an exhausted work limit fails as work_limit an expired operation as deadline and any other refusal as model_failure, all unsent', async (t) => {
    const reasons = [
      ['attempts_exhausted', 'work_limit'],
      ['envelope_exceeded', 'work_limit'],
      ['operation_expired', 'deadline'],
      ['account_limit_exceeded', 'model_failure'],
    ] as const;
    for (const [reason, expected] of reasons) {
      const s = await scenario(t, {
        world: { row: callRow() },
        usage: { reserveAttempt: () => refusal(reason) },
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), {
        kind: 'failed',
        reason: expected,
      });
      assert.equal(s.seen.invoked, 0);
    }
  });

  it('MEX-20 a busy reservation or a commit Usage does not acknowledge throws ModelCallUnacknowledged', async (t) => {
    const busy = await scenario(t, {
      world: {
        row: callRow(),
        failing: new Map([['pg_advisory_xact_lock', lockRefused()]]),
      },
    });
    await assert.rejects(
      runModelCall(busy.deps, busy.input),
      ModelCallUnacknowledged,
    );
    const lostCommit = await scenario(t, {
      world: {
        row: callRow(),
        failing: new Map([['commit', new Error('lost')]]),
      },
    });
    await assert.rejects(
      runModelCall(lostCommit.deps, lostCommit.input),
      ModelCallUnacknowledged,
    );
    assert.equal(lostCommit.seen.invoked, 0);
  });

  it('MEX-6 admit runs after the finance lock and the scope lock, then one authorization; the send follows', async (t) => {
    const s = await scenario(t, { world: { row: callRow() } });
    await runModelCall(s.deps, s.input);
    const at = s.events.indexOf('usage:authorizeAttempt');
    assert.deepEqual(s.events.slice(at - 3, at), [
      'finance-lock',
      'scope-lock',
      'admit',
    ]);
    assert.equal(s.usage.inputsOf('authorizeAttempt').length, 1);
  });

  it('MEX-6 MEX-7 when admit returns false the reservation is released in that transaction, the call fails as cancelled, nothing is sent', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow() },
      input: { admit: () => Promise.resolve(false) },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
    });
    assert.deepEqual(
      s.usage.calls.map(({ name }) => name),
      ['reserveAttempt', 'releaseAttempt'],
    );
    assert.equal(s.seen.invoked, 0);
    assert.equal(
      issued(s.statements, 'update "model_call"')
        .at(-1)
        ?.values.includes('released'),
      true,
    );
  });

  it('MEX-8 a refused admit whose release Usage does not acknowledge leaves the call held', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow() },
      input: { admit: () => Promise.resolve(false) },
      usage: {
        releaseAttempt: () => Promise.resolve({ status: 'not_reserved' }),
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-8 a refused authorization is released and never sent: a work limit fails, other reasons leave the call released', async (t) => {
    for (const [reason, expected] of [
      ['envelope_exceeded', { kind: 'failed', reason: 'work_limit' }],
      ['operation_closed', { kind: 'released' }],
    ] as const) {
      const s = await scenario(t, {
        world: { row: callRow() },
        usage: { authorizeAttempt: () => refusal(reason) },
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), expected);
      assert.equal(s.seen.invoked, 0);
      assert.equal(s.usage.inputsOf('releaseAttempt').length, 1);
    }
  });

  it('MEX-8 MEX-26 an attempt another run already authorized gets no second permit: the call is held and nothing is sent', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow() },
      usage: {
        authorizeAttempt: () => Promise.resolve({ status: 'not_reserved' }),
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
    assert.equal(s.seen.invoked, 0);
    assert.equal(s.usage.inputsOf('releaseAttempt').length, 0);
  });

  it('MEX-8 an authorization whose lock is refused throws ModelCallUnacknowledged and sends nothing', async (t) => {
    let locks = 0;
    const s = await scenario(t, {
      world: { row: callRow() },
      input: {
        scope: {
          id: SCOPE,
          // The reservation takes the lock; the authorization is refused it.
          lock: () =>
            ++locks === 1 ? Promise.resolve() : Promise.reject(lockRefused()),
        },
      },
    });
    await assert.rejects(
      runModelCall(s.deps, s.input),
      ModelCallUnacknowledged,
    );
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-8 a refused authorization that cannot be released leaves the call held', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow() },
      usage: {
        authorizeAttempt: () => refusal('operation_closed'),
        releaseAttempt: () => Promise.resolve({ status: 'not_reserved' }),
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
  });

  it('MEX-9 a call that reaches its deadline after its reservation is released, never authorized or sent', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow({ state: 'reserved', usageAttemptId: ATTEMPT }) },
      // The deadline is reached between the reservation and the send.
      clock: () => LATER,
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'deadline',
    });
    assert.deepEqual(
      s.usage.calls.map(({ name }) => name),
      ['reserveAttempt', 'releaseAttempt'],
    );
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-8 a cancelled call is released exactly once and never sent; an unacknowledged release leaves it held', async (t) => {
    const controller = new AbortController();
    controller.abort();
    const request = { ...scopeRequest(), abortSignal: controller.signal };
    const s = await scenario(t, {
      world: { row: callRow() },
      input: { request },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
    });
    assert.equal(s.usage.inputsOf('releaseAttempt').length, 1);
    assert.equal(s.seen.invoked, 0);
    const held = await scenario(t, {
      world: { row: callRow() },
      input: { request },
      usage: {
        releaseAttempt: () => Promise.resolve({ status: 'not_reserved' }),
      },
    });
    assert.deepEqual(await runModelCall(held.deps, held.input), {
      kind: 'held',
    });
  });
});

function scopeRequest() {
  return {
    maxOutputTokens: 100,
    instructions: 'Be brief',
    messages: [{ role: 'user' as const, content: 'hi' }],
    toolChoice: 'none' as const,
  };
}

describe('the send', () => {
  it('MEX-8 MEX-10 a step Models proved unsent releases the authorized attempt as not sent, so a later run may send', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow() },
      script: { outcome: unsentOutcome(), skipPermit: true },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'released' });
    assert.deepEqual(s.usage.inputsOf('releaseAttempt'), [
      { attemptId: ATTEMPT, execution: s.input.execution, notSent: true },
    ]);
    assert.deepEqual(s.usage.inputsOf('settleAttempt'), []);
  });

  it('MEX-8 a proven-unsent step whose release Usage does not acknowledge leaves the call held', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow() },
      script: { outcome: unsentOutcome(), skipPermit: true },
      usage: {
        releaseAttempt: () => Promise.resolve({ status: 'not_reserved' }),
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
  });

  it('MEX-8 the permit is bound to the exact wire: other bytes are refused and the permit is used once', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow() },
      script: { outcome: sentOutcome(), wrongBytesFirst: true },
    });
    await runModelCall(s.deps, s.input);
    assert.deepEqual(s.seen.permits, [false, false, false]);
  });

  it('MEX-10 a released call runs again under the next reservation key', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow({ state: 'released', usageAttemptId: ATTEMPT }) },
    });
    await runModelCall(s.deps, s.input);
    const reset = issued(s.statements, 'update "model_call"')[0];
    assert.ok(reset?.values.includes(`model-call/${CALL_ID}/2`));
    assert.ok(reset?.values.includes('recorded'));
  });

  it('MEX-10 a released call another run already reset is read again, and a released one stays released', async (t) => {
    const s = await scenario(t, {
      world: {
        row: callRow({ state: 'released' }),
        updateMoves: false,
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'released' });
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-12 each provider effect id is reported once to Usage as unknown, and settlement waits for the reports', async (t) => {
    let early = 0;
    const order: string[] = [];
    const s = await scenario(t, {
      world: { row: callRow() },
      script: { outcome: sentOutcome(), effectIds: ['gen-1', 'gen-1'] },
      usage: {
        settleAttempt: async (_tx, _fin, input) => {
          const kind = input.outcome.kind;
          early += kind === 'unknown' ? 1 : 0;
          if (kind === 'unknown') {
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
          order.push(kind);
          return { status: 'settled', flags: [] };
        },
      },
    });
    await runModelCall(s.deps, s.input);
    assert.equal(early, 1);
    assert.deepEqual(order, ['unknown', 'charged']);
    assert.deepEqual(s.usage.inputsOf('settleAttempt')[0], {
      attemptId: ATTEMPT,
      outcome: { kind: 'unknown', effectId: 'gen-1' },
    });
  });

  it('MEX-12 a failed early report is logged without content and changes nothing else', async (t) => {
    const errors = captureErrors();
    t.after(errors.restore);
    let first = true;
    const s = await scenario(t, {
      world: { row: callRow() },
      script: { outcome: sentOutcome(), effectIds: ['gen-1'] },
      usage: {
        settleAttempt: () => {
          if (first) {
            first = false;
            return refusal('attempt_missing');
          }
          return Promise.resolve({ status: 'settled', flags: [] });
        },
      },
    });
    const result = await runModelCall(s.deps, s.input);
    assert.equal(result.kind, 'accepted');
    assert.deepEqual(errors.lines(), [
      'model call: the early provider id was not reported',
    ]);
  });

  it('MEX-12 an early report that throws is dropped the same way', async (t) => {
    const errors = captureErrors();
    t.after(errors.restore);
    let first = true;
    const s = await scenario(t, {
      world: { row: callRow() },
      script: { outcome: sentOutcome(), effectIds: ['gen-1'] },
      usage: {
        settleAttempt: () => {
          if (first) {
            first = false;
            return Promise.reject(new Error('boom'));
          }
          return Promise.resolve({ status: 'settled', flags: [] });
        },
      },
    });
    assert.equal((await runModelCall(s.deps, s.input)).kind, 'accepted');
    assert.equal(errors.lines().length, 1);
  });

  it('MEX-27 an unknown outcome keeps the reservation held: nothing is released and no result is kept', async (t) => {
    const s = await scenario(t, {
      world: { row: callRow() },
      script: {
        outcome: sentOutcome({
          evidence: {
            qualified: false,
            reason: 'unreadable',
            effectIds: [],
            usage: {},
          },
        }),
      },
      usage: {
        attemptClearance: () => Promise.resolve(clearanceOf('flagged')),
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
    assert.deepEqual(s.usage.inputsOf('releaseAttempt'), []);
    assert.deepEqual(s.usage.inputsOf('settleAttempt'), [
      { attemptId: ATTEMPT, outcome: { kind: 'unknown' } },
    ]);
  });
});
