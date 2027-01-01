// Specification: the finance transactions of a call, through `CallTransactionService` (MEX-20, MEX-109,
// MEX-110, MEX-210), with the database scripted and Usage's fake.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  OPERATION,
  refusal,
  scenario,
  type Options,
} from '../../test/fixtures/call-world.js';
import { ModelCallUnacknowledged } from '../record/model-call.errors.js';
import { CallTransactionService } from './call-transaction.service.js';

async function setup(options: Options = {}) {
  const s = await scenario(options);
  const { db, usage } = s.deps;
  return { ...s, transactions: new CallTransactionService(db, usage.finance) };
}

/** The tries of a settlement that allow `again` more, without a wait. */
const tries = (again: number) => {
  let left = again;
  return {
    waitForNextTry: () => Promise.resolve((left -= 1) >= 0),
  };
};

const names = (s: Awaited<ReturnType<typeof setup>>) =>
  s.usage.calls.map(({ name }) => name);

describe('a settlement that is tried again', () => {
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
      const done = s.transactions.commitRepeating(
        { what: 'the settlement', operationId: OPERATION },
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
      s.transactions.commitRepeating(
        { what: 'the settlement', operationId: OPERATION },
        () => Promise.resolve(),
        tries(6),
      ),
      ModelCallUnacknowledged,
    );
    assert.deepEqual(names(s), ['financeTransaction']);
  });

  it('MEX-210 MEX-215 a settlement that Usage reports as refused by the server, with nothing thrown by its body, is tried once, and its failure is named and passed on', async () => {
    const failure = { kind: 'refused', sqlstate: '23514' } as const;
    const s = await setup({
      tell: (u) => {
        u.answer('financeTransaction', {
          ...refusal('transaction_failed'),
          failure,
        });
      },
    });
    const ended: unknown[] = [];
    await assert.rejects(
      s.transactions.commitRepeating(
        { what: 'the settlement', operationId: OPERATION },
        () => Promise.resolve(),
        tries(6),
        (...how) => ended.push(how),
      ),
      (error) => {
        assert.ok(error instanceof ModelCallUnacknowledged);
        assert.deepEqual(error.cause, failure);
        return true;
      },
    );
    assert.deepEqual(ended, [[1, 'refused', false]]);
    assert.deepEqual(names(s), ['financeTransaction']);
  });

  it('MEX-20 a settlement and a transition that Usage refused as busy name the lock that was waited for', async () => {
    const busy = { kind: 'refused', code: 'busy', lock: 'totals' } as const;
    const s = await setup({
      tell: (u) => {
        u.answer('financeTransaction', busy, 2);
      },
    });
    const step = { what: 'the step', operationId: OPERATION };
    const change = () => Promise.resolve();
    const named = (error: unknown) => {
      assert.ok(error instanceof ModelCallUnacknowledged);
      assert.deepEqual(error.cause, busy);
      return true;
    };
    await assert.rejects(
      s.transactions.commitRepeating(step, change, tries(0)),
      named,
    );
    await assert.rejects(s.transactions.commit(step.what, step, change), named);
  });

  it('MEX-20 MEX-110 an unacknowledged commit is tried again, and the run fails when no try is left', async () => {
    const s = await setup({
      world: { failing: new Map([['commit', new Error('lost')]]) },
    });
    await assert.rejects(
      s.transactions.commitRepeating(
        { what: 'the settlement', operationId: OPERATION },
        () => Promise.resolve(),
        tries(2),
      ),
      ModelCallUnacknowledged,
    );
    assert.equal(names(s).length, 3);
  });
});
