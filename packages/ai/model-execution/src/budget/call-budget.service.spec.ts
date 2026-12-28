// Specification: a call's money in Usage, through `CallBudgetService` (MEX-5, MEX-6, MEX-8, MEX-12,
// MEX-13, MEX-18, MEX-20, MEX-26), with the
// database scripted and Usage's fake holding the attempts.
import assert from 'node:assert/strict';
import { describe, it, vi } from 'vitest';
import {
  ATTEMPT,
  CALL_ID,
  OPERATION,
  SCOPE,
  WIRE,
  callRow,
  field,
  issued,
  refusal,
  scenario,
  scopeOf,
  seededAttempt,
  setOf,
  throwingLogger,
  type Options,
} from '../../test/fixtures/call-world.js';
import { CallBudgetService } from './call-budget.service.js';
import { CallLogClient } from '../telemetry/call-log.client.js';
import { CallTelemetryClient } from '../telemetry/call-telemetry.client.js';
import { createTextStore } from '@offscreen/text-versioning/store';
import { CallTraceState } from '../record/call-trace.state.js';
import {
  ModelCallUnacknowledged,
  ScopeMismatch,
} from '../record/model-call.errors.js';
import { ModelCallRepository } from '../record/model-call.repository.js';

/** The budget over one scenario, and the call it is asked about. */
async function setup(options: Options = {}) {
  const s = await scenario(options);
  const budget = new CallBudgetService(
    s.deps.db,
    s.deps.usage,
    new ModelCallRepository(s.deps.db),
    new CallTelemetryClient(),
    createTextStore(),
    new CallLogClient(s.log),
  );
  const row = s.world.row ?? callRow();
  const call = {
    invoker: s.deps.invoker,
    input: s.input,
    row,
    trace: new CallTraceState(s.input),
  };
  return { ...s, budget, row, call };
}

const conflict = { kind: 'conflict' } as const;

/** The tries of a settlement that allow `again` more, without a wait. */
const tries = (again: number) => {
  let left = again;
  return {
    waitForNextTry: () => Promise.resolve((left -= 1) >= 0),
  };
};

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
  it('MEX-5 MEX-98 the quote for the exact wire is reserved on the route under the row’s key, and the row keeps the attempt', async () => {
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

  it('MEX-99 MEX-100 a route the allocation does not cover ends the call failed, unsent, and is logged as a configuration fault', async () => {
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
    assert.deepEqual(s.log.error.mock.calls, [
      [
        {
          operationId: OPERATION,
          ordinal: 1,
          source: 'llm',
          provider: 'openrouter',
          item: 'model-a',
        },
        'model call route is not an allocation of its operation',
      ],
    ]);
    assert.deepEqual(states(s), []);
  });

  it('MEX-97 a replay of an earlier reservation only verifies it and never reserves again', async () => {
    const s = await setup({
      world: { row: callRow({ state: 'reserved', usageAttemptId: ATTEMPT }) },
    });
    await s.budget.reserve(s.call, WIRE);
    const [reserved] = s.usage.inputsOf('reserveAttempt');
    assert.deepEqual(field(reserved, 'expect'), 'existing');
  });

  it('MEX-97 a changed reservation or a conflicting key leaves the call held', async () => {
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

  it('MEX-101 an exhausted work limit fails as work_limit an expired operation as deadline and any other refusal as model_failure, all unsent', async () => {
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
    // Only a settlement is tried again (MEX-109).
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

  it('MEX-6 MEX-103 when admit returns false the reservation is released in that transaction and nothing is authorized', async () => {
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

  it('MEX-107 a refused admit whose release Usage does not acknowledge is unreleased', async () => {
    const s = await setup({
      world: { row: reserved() },
      input: { admit: () => Promise.resolve(false) },
      tell: (u) => {
        u.answer('releaseAttempt', { kind: 'not_reserved' });
      },
    });
    assert.deepEqual(await s.budget.authorize(s.call, ATTEMPT), {
      kind: 'unreleased',
    });
    assert.deepEqual(states(s), []);
  });

  it('MEX-106 a refused authorization is released with Usage’s reason', async () => {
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
        u.answer('authorizeAttempt', { kind: 'not_reserved' });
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

  it('MEX-107 a refused authorization that cannot be released is unreleased', async () => {
    const s = await setup({
      world: { row: reserved() },
      tell: (u) => {
        u.answer('authorizeAttempt', refusal('operation_closed'));
        u.answer('releaseAttempt', { kind: 'not_reserved' });
      },
    });
    assert.deepEqual(await s.budget.authorize(s.call, ATTEMPT), {
      kind: 'unreleased',
    });
  });
});

describe('the release', () => {
  it('MEX-107 a release counts, and moves the row from the state it left, only when Usage acknowledges it', async () => {
    for (const [answer, done, moved] of [
      [undefined, true, ['released']],
      [{ kind: 'not_reserved' } as const, false, []],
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

  it('MEX-10 MEX-106 an authorized attempt is released as not sent, leaving the authorized state', async () => {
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
  it('MEX-108 a refused early record is logged without content', async () => {
    const s = await setup({
      tell: (u) => {
        u.answer('recordEffect', refusal('attempt_missing'));
      },
    });
    await s.budget.recordEffect(ATTEMPT, 'gen-1');
    assert.deepEqual(s.log.error.mock.calls, [
      [
        { usageAttemptId: ATTEMPT },
        'model call early provider id not recorded',
      ],
    ]);
  });

  it('MEX-108 an early record that throws is dropped the same way', async () => {
    const s = await setup({
      tell: (u) => {
        u.answer('recordEffect', new Error('boom'));
      },
    });
    await s.budget.recordEffect(ATTEMPT, 'gen-1');
    assert.deepEqual(s.log.error.mock.calls, [
      [
        { usageAttemptId: ATTEMPT },
        'model call early provider id not recorded',
      ],
    ]);
  });

  it('MEX-12 a recorded id logs nothing', async () => {
    const s = await setup({
      world: {
        row: callRow({ state: 'authorized', usageAttemptId: ATTEMPT }),
      },
    });
    await s.budget.recordEffect(ATTEMPT, 'gen-1');
    assert.deepEqual(s.usage.inputsOf('recordEffect'), [
      { attemptId: ATTEMPT, effectId: 'gen-1' },
    ]);
    assert.deepEqual(s.log.error.mock.calls, []);
  });
});

describe('the settlement', () => {
  it('MEX-169 what Usage warns of is logged with the attempt’s id, and the settlement stands', async () => {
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
    const settled = await s.budget.commitRepeating(
      'the settlement',
      (tx, fin) =>
        s.budget.settle(tx, fin, {
          attemptId: ATTEMPT,
          outcome: {
            costUsd: '0.000123',
            basis: 'reported',
            effectId: 'gen-1',
          },
        }),
      tries(0),
    );
    assert.equal(settled.kind, 'settled');
    assert.deepEqual(s.log.warn.mock.calls, [
      [
        {
          usageAttemptId: ATTEMPT,
          warnings: ['effect_claimed'],
          costUsd: '0.000123',
          effectId: 'gen-1',
        },
        'usage warned of a model call settlement',
      ],
    ]);
  });

  it('MEX-209 a warning that cannot be written leaves the settlement committed', async () => {
    const s = await setup({
      logger: throwingLogger(),
      world: {
        row: callRow({ state: 'authorized', usageAttemptId: ATTEMPT }),
        attempts: [
          seededAttempt({ state: 'authorized' }),
          seededAttempt({
            attemptId: '00000000-0000-4000-8000-0000000000d2',
            attemptKey: 'other',
            state: 'settled',
          }),
        ],
      },
    });
    const settled = await s.budget.commitRepeating(
      'the settlement',
      (tx, fin) =>
        s.budget.settle(tx, fin, {
          attemptId: ATTEMPT,
          outcome: {
            costUsd: '0.000123',
            basis: 'reported',
            effectId: 'gen-1',
          },
        }),
      tries(0),
    );
    assert.equal(settled.kind, 'settled');
    assert.equal(s.log.warn.mock.calls.length, 1);
  });

  it('MEX-209 a route fault that cannot be written still ends the call failed', async () => {
    const s = await setup({
      logger: throwingLogger(),
      world: { row: callRow() },
      tell: (u) => {
        u.answer('reserveAttempt', refusal('route_mismatch'));
      },
    });
    assert.deepEqual(await s.budget.reserve(s.call, WIRE), {
      kind: 'failed',
      reason: 'model_failure',
    });
    assert.equal(s.log.error.mock.calls.length, 1);
  });

  it('MEX-109 a transaction refused as busy is tried for as long as another try is allowed', async () => {
    for (const [times, succeeds] of [
      [6, true],
      [7, false],
    ] as const) {
      const s = await setup({
        tell: (u) => {
          u.answer('financeTransaction', refusal('busy'), times);
        },
      });
      let ran = 0;
      const done = s.budget.commitRepeating(
        'the settlement',
        () => Promise.resolve((ran += 1)),
        tries(6),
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
      assert.equal(names(s).length, 7);
    }
  });

  it('MEX-210 a refusal that another try cannot cure is not tried again', async () => {
    const s = await setup({
      tell: (u) => {
        u.answer('financeTransaction', refusal('invalid_input'));
      },
    });
    await assert.rejects(
      s.budget.commitRepeating(
        'the settlement',
        () => Promise.resolve(),
        tries(6),
      ),
      ModelCallUnacknowledged,
    );
    assert.deepEqual(names(s), ['financeTransaction']);
  });

  it('MEX-20 MEX-110 an unacknowledged commit is tried again, and the run fails when no try is left', async () => {
    const s = await setup({
      world: { failing: new Map([['commit', new Error('lost')]]) },
    });
    await assert.rejects(
      s.budget.commitRepeating(
        'the settlement',
        () => Promise.resolve(),
        tries(2),
      ),
      ModelCallUnacknowledged,
    );
    assert.equal(names(s).length, 3);
  });
});

describe('recovery of an operation', () => {
  const recover = (s: Awaited<ReturnType<typeof setup>>) =>
    s.budget.settleOpenCalls({
      operationId: OPERATION,
      execution: s.input.execution,
      scope: scopeOf(s.events),
    });

  it('MEX-18 MEX-63 an authorized call whose attempt is clear is settled and a released one is released, with nothing sent', async () => {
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
      'usage:readAttemptClearance',
    ]);
    assert.deepEqual(states(s), ['settled', 'released']);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-27 MEX-111 an attempt still authorized is settled at its reservation, estimated', async () => {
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

  it('MEX-114 a consumer resolves the open calls inside its own finance transaction', async () => {
    const s = await setup({
      world: { calls: [callRow({ state: 'authorized' })] },
    });
    const read = vi.spyOn(ModelCallRepository.prototype, 'findOfOperation');
    const committed = await s.usage.services.finance.financeTransaction(
      s.deps.db,
      async (tx, fin) => {
        await s.budget.settleOpenCallsIn(tx, fin, {
          operationId: OPERATION,
          execution: s.input.execution,
          scope: scopeOf(s.events),
        });
        assert.equal(read.mock.calls[0]?.[1], tx);
      },
    );
    assert.deepEqual(committed, { kind: 'committed', value: undefined });
    assert.equal(issued(s.statements, 'begin').length, 1);
    assert.equal(issued(s.statements, 'update "model_call"').length, 1);
  });

  it('MEX-113 an attempt Usage does not have or does not settle is an error that changes nothing', async () => {
    for (const [name, answer] of [
      ['readAttemptClearance', { kind: 'absent' as const }],
      ['readAttemptClearance', refusal('invalid_input')],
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
