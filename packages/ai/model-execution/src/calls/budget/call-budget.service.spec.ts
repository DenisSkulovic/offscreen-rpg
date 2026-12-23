// Specification: a call's money in Usage and its answer from the records, through
// `CallBudgetService` (MEX-5 to MEX-8, MEX-12, MEX-13, MEX-17, MEX-18, MEX-20, MEX-26), with the
// database scripted and Usage's fake holding the attempts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import { createUsageServices } from '@offscreen/usage/composition';
import {
  ATTEMPT,
  CALL_ID,
  OPERATION,
  RESULT_TEXT,
  SCOPE,
  WIRE,
  callRow,
  captureLog,
  field,
  issued,
  refusal,
  scenario,
  scopeOf,
  seededAttempt,
  setOf,
  type Options,
} from '../../../test/fixtures/call-world.js';
import { callParts } from '../../../test/fixtures/call-parts.js';
import { CallTelemetryClient } from '../../telemetry/call-telemetry.client.js';
import { CallTraceState } from '../record/call-trace.state.js';
import {
  ModelCallUnacknowledged,
  ScopeMismatch,
} from '../record/model-call.errors.js';
import { ModelCallRepository } from '../record/model-call.repository.js';
import type { Row } from '../record/model-call.types.js';
import { CallBudgetService } from './call-budget.service.js';

/** The budget over one scenario, and the call it is asked about. */
async function setup(options: Options = {}) {
  const s = await scenario(options);
  const { budget } = callParts(s.deps);
  const row = s.world.row ?? callRow();
  const call = {
    invoker: s.deps.invoker,
    input: s.input,
    row,
    trace: new CallTraceState(s.input),
  };
  return { ...s, budget, row, call };
}

const conflict = { status: 'conflict' } as const;

/** What PostgreSQL answers when a lock is not granted in time. */
const lockRefused = () =>
  Object.assign(new Error('lock timeout'), {
    code: '55P03',
    severity: 'ERROR',
  });

const names = (s: Awaited<ReturnType<typeof setup>>) =>
  s.usage.calls.map(({ name }) => name);

const states = (s: Awaited<ReturnType<typeof setup>>) =>
  issued(s.statements, 'update "model_call"').map(
    (statement) => setOf(statement).state,
  );

describe('the reservation', () => {
  it('MEX-5 the quote for the exact wire is reserved on the route under the row’s key, and the row keeps the attempt', async () => {
    const quoted: unknown[] = [];
    const s = await setup({
      world: { row: callRow({ reservationKey: `model-call/${CALL_ID}/3` }) },
      input: {
        quote: (wire) => {
          quoted.push(wire);
          return 1_234n;
        },
      },
    });
    assert.deepEqual(await s.budget.reserve(s.call, WIRE), {
      kind: 'reserved',
      usageAttemptId: ATTEMPT,
    });
    assert.deepEqual(quoted, [WIRE]);
    assert.deepEqual(s.usage.inputsOf('reserveAttempt'), [
      {
        operationId: OPERATION,
        execution: 'execution-1',
        attemptKey: `model-call/${CALL_ID}/3`,
        source: 'llm',
        provider: 'openrouter',
        item: 'model-a',
        host: 'host-a',
        amountMicrousd: 1_234n,
      },
    ]);
    assert.deepEqual(s.events.slice(0, 3), [
      'usage:financeTransaction',
      'scope-lock',
      'usage:reserveAttempt',
    ]);
    assert.deepEqual(states(s), ['reserved']);
  });

  it('MEX-5 a route the allocation does not cover ends the call failed, unsent, and is logged as a configuration fault', async (t) => {
    const errors = captureLog('error');
    t.after(errors.restore);
    const s = await setup({
      world: { row: callRow() },
      tell: (u) => {
        u.answer('reserveAttempt', refusal('route_mismatch'));
      },
    });
    assert.deepEqual(await s.budget.reserve(s.call, WIRE), {
      kind: 'failed',
      reason: 'model_failure',
    });
    assert.deepEqual(errors.lines(), [
      `model call: operation ${OPERATION} call 1 configuration fault: the route llm/openrouter/model-a is not an allocation of its operation`,
    ]);
    assert.deepEqual(states(s), []);
  });

  it('MEX-5 a replay of an earlier reservation only verifies it and never reserves again', async () => {
    const s = await setup({
      world: { row: callRow({ state: 'reserved', usageAttemptId: ATTEMPT }) },
    });
    await s.budget.reserve(s.call, WIRE);
    const [reserved] = s.usage.inputsOf('reserveAttempt');
    assert.deepEqual(field(reserved, 'expect'), 'existing');
  });

  it('MEX-5 a changed reservation or a conflicting key leaves the call held', async () => {
    for (const answer of [refusal('reservation_mismatch'), conflict]) {
      const s = await setup({
        world: { row: callRow() },
        tell: (u) => {
          u.answer('reserveAttempt', answer);
        },
      });
      assert.deepEqual(await s.budget.reserve(s.call, WIRE), { kind: 'held' });
      assert.deepEqual(states(s), []);
    }
  });

  it('MEX-5 an exhausted work limit fails as work_limit an expired operation as deadline and any other refusal as model_failure, all unsent', async () => {
    const reasons = [
      ['attempts_exhausted', 'work_limit'],
      ['envelope_exceeded', 'work_limit'],
      ['operation_expired', 'deadline'],
      ['account_limit_exceeded', 'model_failure'],
    ] as const;
    for (const [reason, expected] of reasons) {
      const s = await setup({
        world: { row: callRow() },
        tell: (u) => {
          u.answer('reserveAttempt', refusal(reason));
        },
      });
      assert.deepEqual(await s.budget.reserve(s.call, WIRE), {
        kind: 'failed',
        reason: expected,
      });
      assert.deepEqual(states(s), []);
    }
  });

  it('MEX-20 a busy reservation or a commit Usage does not acknowledge throws ModelCallUnacknowledged', async () => {
    const busy = await setup({
      world: { row: callRow() },
      tell: (u) => {
        u.answer('financeTransaction', refusal('busy'));
      },
    });
    await assert.rejects(
      busy.budget.reserve(busy.call, WIRE),
      ModelCallUnacknowledged,
    );
    // Only a settlement is tried again (MEX-13).
    assert.deepEqual(names(busy), ['financeTransaction']);
    const lostCommit = await setup({
      world: {
        row: callRow(),
        failing: new Map([['commit', new Error('lost')]]),
      },
    });
    await assert.rejects(
      lostCommit.budget.reserve(lostCommit.call, WIRE),
      ModelCallUnacknowledged,
    );
  });
});

describe('the authorization', () => {
  const reserved = () =>
    callRow({ state: 'reserved', usageAttemptId: ATTEMPT });

  it('MEX-6 admit runs after the finance lock and the scope lock, then one authorization', async () => {
    const s = await setup({ world: { row: reserved() } });
    assert.deepEqual(await s.budget.authorize(s.call, ATTEMPT), {
      kind: 'authorized',
    });
    assert.deepEqual(s.events, [
      'usage:financeTransaction',
      'scope-lock',
      'admit',
      'usage:authorizeAttempt',
    ]);
    assert.deepEqual(s.usage.inputsOf('authorizeAttempt'), [
      { attemptId: ATTEMPT, execution: 'execution-1' },
    ]);
    assert.deepEqual(states(s), ['authorized']);
  });

  it('MEX-6 MEX-7 when admit returns false the reservation is released in that transaction and nothing is authorized', async () => {
    const s = await setup({
      world: { row: reserved() },
      input: { admit: () => Promise.resolve(false) },
    });
    assert.deepEqual(await s.budget.authorize(s.call, ATTEMPT), {
      kind: 'revoked',
    });
    assert.deepEqual(names(s), ['financeTransaction', 'releaseAttempt']);
    assert.deepEqual(states(s), ['released']);
  });

  it('MEX-8 a refused admit whose release Usage does not acknowledge is unreleased', async () => {
    const s = await setup({
      world: { row: reserved() },
      input: { admit: () => Promise.resolve(false) },
      tell: (u) => {
        u.answer('releaseAttempt', { status: 'not_reserved' });
      },
    });
    assert.deepEqual(await s.budget.authorize(s.call, ATTEMPT), {
      kind: 'unreleased',
    });
    assert.deepEqual(states(s), []);
  });

  it('MEX-8 a refused authorization is released with Usage’s reason', async () => {
    for (const reason of ['envelope_exceeded', 'operation_closed'] as const) {
      const s = await setup({
        world: { row: reserved() },
        tell: (u) => {
          u.answer('authorizeAttempt', refusal(reason));
        },
      });
      assert.deepEqual(await s.budget.authorize(s.call, ATTEMPT), {
        kind: 'refused',
        reason,
      });
      assert.equal(s.usage.inputsOf('releaseAttempt').length, 1);
      assert.deepEqual(states(s), ['released']);
    }
  });

  it('MEX-8 MEX-26 an attempt another run already authorized gets no second permit and is not released', async () => {
    const s = await setup({
      world: { row: reserved() },
      tell: (u) => {
        u.answer('authorizeAttempt', { status: 'not_reserved' });
      },
    });
    assert.deepEqual(await s.budget.authorize(s.call, ATTEMPT), {
      kind: 'unknown',
    });
    assert.equal(s.usage.inputsOf('releaseAttempt').length, 0);
    assert.deepEqual(states(s), []);
  });

  it('MEX-8 an authorization whose lock is refused throws ModelCallUnacknowledged', async () => {
    const s = await setup({
      world: { row: reserved() },
      input: {
        scope: { id: SCOPE, lock: () => Promise.reject(lockRefused()) },
      },
    });
    await assert.rejects(
      s.budget.authorize(s.call, ATTEMPT),
      ModelCallUnacknowledged,
    );
    assert.deepEqual(s.usage.inputsOf('authorizeAttempt'), []);
  });

  it('MEX-8 a refused authorization that cannot be released is unreleased', async () => {
    const s = await setup({
      world: { row: reserved() },
      tell: (u) => {
        u.answer('authorizeAttempt', refusal('operation_closed'));
        u.answer('releaseAttempt', { status: 'not_reserved' });
      },
    });
    assert.deepEqual(await s.budget.authorize(s.call, ATTEMPT), {
      kind: 'unreleased',
    });
  });
});

describe('the release', () => {
  it('MEX-8 a release counts, and moves the row from the state it left, only when Usage acknowledges it', async () => {
    for (const [answer, done, moved] of [
      [undefined, true, ['released']],
      [{ status: 'not_reserved' } as const, false, []],
    ] as const) {
      const s = await setup({
        world: { row: callRow({ state: 'reserved' }) },
        tell: (u) => {
          if (answer) {
            u.answer('releaseAttempt', answer);
          }
        },
      });
      assert.equal(await s.budget.release(s.call, ATTEMPT), done);
      assert.deepEqual(states(s), moved);
      assert.deepEqual(s.usage.inputsOf('releaseAttempt'), [
        { attemptId: ATTEMPT, execution: 'execution-1' },
      ]);
    }
  });

  it('MEX-8 MEX-10 an authorized attempt is released as not sent, leaving the authorized state', async () => {
    const s = await setup({
      world: { row: callRow({ state: 'authorized' }) },
    });
    await s.budget.release(s.call, ATTEMPT, 'authorized');
    assert.deepEqual(s.usage.inputsOf('releaseAttempt'), [
      { attemptId: ATTEMPT, execution: 'execution-1', notSent: true },
    ]);
    const [move] = issued(s.statements, 'update "model_call"');
    assert.ok(move?.values.includes('authorized'));
  });
});

describe('the early provider id', () => {
  it('MEX-12 a refused early record is logged without content', async (t) => {
    const errors = captureLog('error');
    t.after(errors.restore);
    const s = await setup({
      tell: (u) => {
        u.answer('recordEffect', refusal('attempt_missing'));
      },
    });
    await s.budget.recordEffect(ATTEMPT, 'gen-1');
    assert.deepEqual(errors.lines(), [
      `model call: the early provider id of ${ATTEMPT} was not recorded`,
    ]);
  });

  it('MEX-12 an early record that throws is dropped the same way', async (t) => {
    const errors = captureLog('error');
    t.after(errors.restore);
    const s = await setup({
      tell: (u) => {
        u.answer('recordEffect', new Error('boom'));
      },
    });
    await s.budget.recordEffect(ATTEMPT, 'gen-1');
    assert.deepEqual(errors.lines(), [
      `model call: the early provider id of ${ATTEMPT} was not recorded`,
    ]);
  });

  it('MEX-12 a recorded id logs nothing', async (t) => {
    const errors = captureLog('error');
    t.after(errors.restore);
    const s = await setup({
      world: {
        row: callRow({ state: 'authorized', usageAttemptId: ATTEMPT }),
      },
    });
    await s.budget.recordEffect(ATTEMPT, 'gen-1');
    assert.deepEqual(s.usage.inputsOf('recordEffect'), [
      { attemptId: ATTEMPT, effectId: 'gen-1' },
    ]);
    assert.deepEqual(errors.lines(), []);
  });
});

describe('the settlement', () => {
  it('MEX-13 what Usage warns of is logged with the attempt’s id, and the settlement stands', async (t) => {
    const log = captureLog('warn');
    t.after(log.restore);
    const s = await setup({
      world: {
        row: callRow({ state: 'authorized', usageAttemptId: ATTEMPT }),
        attempts: [
          seededAttempt({ state: 'authorized' }),
          // Another call already holds the id this one will name.
          seededAttempt({
            attemptId: '00000000-0000-4000-8000-0000000000d2',
            attemptKey: 'other',
            state: 'settled',
          }),
        ],
      },
    });
    const settled = await s.budget.commitWhenFree('the settlement', (tx, fin) =>
      s.budget.settle(tx, fin, {
        attemptId: ATTEMPT,
        outcome: { costUsd: '0.000123', basis: 'reported', effectId: 'gen-1' },
      }),
    );
    assert.equal(settled.status, 'settled');
    const [line, ...more] = log.lines();
    assert.deepEqual(more, []);
    for (const part of ['effect_claimed', ATTEMPT, 'gen-1', '0.000123']) {
      assert.ok(line?.includes(part), line);
    }
  });

  it('MEX-13 a transaction refused as busy is tried five times in all, and only as busy', async () => {
    for (const [times, succeeds] of [
      [4, true],
      [5, false],
    ] as const) {
      const s = await setup({
        tell: (u) => {
          u.answer('financeTransaction', refusal('busy'), times);
        },
      });
      let ran = 0;
      const done = s.budget.commitWhenFree('the settlement', () =>
        Promise.resolve((ran += 1)),
      );
      if (succeeds) {
        assert.equal(await done, 1);
      } else {
        await assert.rejects(done, {
          name: 'ModelCallUnacknowledged',
          message: 'model call: the settlement is not acknowledged',
        });
        assert.equal(ran, 0);
      }
      assert.equal(names(s).length, 5);
    }
  });

  it('MEX-13 a refusal other than busy is not tried again', async () => {
    const s = await setup({
      tell: (u) => {
        u.answer('financeTransaction', refusal('invalid_input'));
      },
    });
    await assert.rejects(
      s.budget.commitWhenFree('the settlement', () => Promise.resolve()),
      ModelCallUnacknowledged,
    );
    assert.deepEqual(names(s), ['financeTransaction']);
  });

  it('MEX-13 MEX-20 an unacknowledged commit is never tried again', async () => {
    const s = await setup({
      world: { failing: new Map([['commit', new Error('lost')]]) },
    });
    await assert.rejects(
      s.budget.commitWhenFree('the settlement', () => Promise.resolve()),
      ModelCallUnacknowledged,
    );
    assert.deepEqual(names(s), ['financeTransaction']);
  });
});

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

describe('the answer from the record', () => {
  const recover = (s: Awaited<ReturnType<typeof setup>>) =>
    s.budget.recover(s.input, s.call.trace);

  it('MEX-17 an accepted call answers its committed result and reserves and charges nothing', async () => {
    const s = await setup({
      world: { row: acceptedRow(), resultText: { text: STORED } },
    });
    assert.deepEqual(await recover(s), {
      kind: 'accepted',
      callId: CALL_ID,
      digest: DIGEST,
      resultText: STORED,
    });
    assert.deepEqual(s.usage.calls, []);
  });

  it('MEX-17 an accepted result is read from the text store, in the scope of the call', async () => {
    const s = await setup({ world: { row: acceptedRow() } });
    const asked: unknown[] = [];
    const texts: Pick<TextStoreService, 'readTexts'> = {
      readTexts: (_executor, scopeId, ids) => {
        asked.push([scopeId, ids]);
        return Promise.resolve([
          { id: RESULT_TEXT, state: 'present', text: 'kept', digest: DIGEST },
        ]);
      },
    };
    const budget = new CallBudgetService(
      s.deps.db,
      createUsageServices(),
      new ModelCallRepository(s.deps.db),
      new CallTelemetryClient(),
      texts,
    );

    const result = await budget.recover(s.input, new CallTraceState(s.input));

    assert.equal(result.kind === 'accepted' && result.resultText, 'kept');
    assert.deepEqual(asked, [[SCOPE, [RESULT_TEXT]]]);
  });

  it('MEX-17 an accepted call whose result is erased or missing is held', async () => {
    const cases = [
      { row: acceptedRow(), resultText: { text: STORED, erased: true } },
      { row: acceptedRow(), resultText: undefined },
      { row: acceptedRow({ resultTextId: null }), resultText: undefined },
      {
        row: acceptedRow({ resultDigest: null }),
        resultText: { text: STORED },
      },
    ];
    for (const world of cases) {
      const s = await setup({ world });
      assert.deepEqual(await recover(s), { kind: 'held' });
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
      const s = await setup({
        world: {
          row: callRow({ state: 'authorized', usageAttemptId: ATTEMPT }),
          attempts: [seededAttempt({ state })],
        },
      });
      assert.deepEqual(await recover(s), expected);
      assert.deepEqual(
        s.usage.inputsOf('settleAttempt').map(({ outcome }) => outcome),
        settled,
      );
    }
  });

  it('MEX-17 MEX-20 a settlement of an open call that is not acknowledged throws ModelCallUnacknowledged', async () => {
    const s = await setup({
      world: {
        row: callRow({ state: 'authorized', usageAttemptId: ATTEMPT }),
        failing: new Map([['commit', new Error('lost')]]),
      },
    });
    await assert.rejects(recover(s), ModelCallUnacknowledged);
  });

  it('MEX-17 a settled call answers failed and a released one released', async () => {
    const cases = [
      ['settled', { kind: 'failed', reason: 'model_failure' }],
      ['released', { kind: 'released' }],
    ] as const;
    for (const [state, expected] of cases) {
      const s = await setup({
        world: {
          row: callRow({ state, usageAttemptId: ATTEMPT }),
          updateMoves: false,
        },
      });
      assert.deepEqual(await recover(s), expected);
      assert.deepEqual(s.usage.inputsOf('reserveAttempt'), []);
    }
  });

  it('MEX-17 a call with no record, or one not yet sent, is held', async () => {
    for (const row of [
      undefined,
      callRow(),
      callRow({ state: 'reserved', usageAttemptId: ATTEMPT }),
    ]) {
      const s = await setup({ world: { row } });
      assert.deepEqual(await recover(s), { kind: 'held' });
      assert.deepEqual(s.usage.calls, []);
    }
  });
});

describe('recovery of an operation', () => {
  const recover = (s: Awaited<ReturnType<typeof setup>>) =>
    s.budget.settleOpenCalls({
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
    const s = await setup({
      world: {
        calls: [settled, released],
        attempts: [
          seededAttempt({ attemptKey: 'k/settled', state: 'settled' }),
          seededAttempt({ attemptKey: 'k/released', state: 'released' }),
        ],
      },
    });
    await recover(s);
    assert.deepEqual(s.events.slice(0, 3), [
      'usage:financeTransaction',
      'scope-lock',
      'usage:attemptClearance',
    ]);
    assert.deepEqual(states(s), ['settled', 'released']);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-18 MEX-27 an attempt still authorized is settled at its reservation, estimated', async () => {
    const s = await setup({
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

  it('MEX-18 a consumer resolves the open calls inside its own finance transaction', async (t) => {
    const s = await setup({
      world: { calls: [callRow({ state: 'authorized' })] },
    });
    const read = t.mock.method(
      ModelCallRepository.prototype,
      'findOfOperation',
    );
    const committed = await s.usage.services.finance.financeTransaction(
      s.deps.db,
      async (tx, fin) => {
        await s.budget.settleOpenCallsIn(tx, fin, {
          operationId: OPERATION,
          execution: s.input.execution,
          scope: scopeOf(s.events),
        });
        assert.equal(read.mock.calls[0]?.arguments[1], tx);
      },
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
      const s = await setup({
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
    const open = [
      'recorded',
      'reserved',
      'accepted',
      'settled',
      'released',
    ] as const;
    const s = await setup({
      world: { calls: open.map((state) => callRow({ state })) },
    });
    await recover(s);
    assert.deepEqual(s.usage.calls, []);
  });

  it('MEX-3 MEX-18 a call of another scope throws before any lock or write', async () => {
    const s = await setup({
      world: {
        calls: [callRow({ scopeId: '00000000-0000-4000-8000-0000000000b2' })],
      },
    });
    await assert.rejects(recover(s), ScopeMismatch);
    assert.deepEqual(s.events, []);
  });
});
