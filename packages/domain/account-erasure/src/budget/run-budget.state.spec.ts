import assert from 'node:assert/strict';
import { test } from 'vitest';
import { RunBudgetState } from './run-budget.state.js';

const MINUTE = 60_000;

test('AE-9 a run takes 20 accounts and no 21st', () => {
  const budget = new RunBudgetState(() => 0);
  for (let taken = 0; taken < 20; taken += 1) {
    assert.equal(budget.allowsAccount(), true);
    budget.takeAccount();
  }
  assert.equal(budget.allowsAccount(), false);
  assert.equal(budget.allowsBeginning(), true);
});

test('AE-10 after 10 minutes a run begins nothing more', () => {
  let now = 500;
  const budget = new RunBudgetState(() => now);
  now += 10 * MINUTE - 1;
  assert.deepEqual(
    [budget.allowsBeginning(), budget.allowsAccount()],
    [true, true],
  );
  now += 1;
  assert.deepEqual(
    [budget.allowsBeginning(), budget.allowsAccount()],
    [false, false],
  );
});
