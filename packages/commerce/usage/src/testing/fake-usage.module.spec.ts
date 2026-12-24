// Specification: the fake Usage of consumers' unit tests (USG-72): it keeps the contract the real
// one keeps, answers what a case tells it, and shows what it was asked.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { atCaseEnd } from '@offscreen/config/case-end';
import { it, vi } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createUsageServices } from '../public/composition.index.js';
import { ToldAnswers } from './told-answers.state.js';
import { fakeUsage } from './fake-usage.module.js';
import { usageContract } from '../../test/fixtures/usage-contract.js';

// Watched only: every other case registers its check as always.
vi.mock('@offscreen/config/case-end', { spy: true });

const { db } = scriptedDatabase();
const ACCOUNT = randomUUID();

usageContract(() => {
  const usage = fakeUsage({
    accounts: [{ userId: 'user-1', accountId: ACCOUNT }],
  });
  return {
    db,
    usage: usage.services,
    payer: () => Promise.resolve({ userId: 'user-1', accountId: ACCOUNT }),
    setFrozen: (_accountId, frozen) => {
      usage.setFrozen(frozen);
      return Promise.resolve();
    },
  };
});

const OPERATION = randomUUID();
const ATTEMPT = randomUUID();
const held = {
  operationId: OPERATION,
  execution: 'exec-1',
  attempts: [{ attemptId: ATTEMPT, attemptKey: 'k1', amountMicrousd: 100n }],
};
const ask = { attemptId: ATTEMPT, execution: 'exec-1' };
const refusal = { status: 'denied', reason: 'operation_closed' } as const;

it('USG-73 USG-75 USG-72 the fake’s reads fall due, are claimed and end by the case’s own time, longest due first', async () => {
  const at = { now: Date.parse('2026-06-01T01:00:00.000Z') };
  const estimate = (attemptKey: string, reconcileAfter: string) => ({
    attemptId: randomUUID(),
    attemptKey,
    state: 'settled' as const,
    basis: 'estimated' as const,
    effectId: attemptKey,
    costUsd: '0.0001',
    endedAt: '2026-06-01T00:00:00.000Z',
    reconcileAfter,
  });
  const later = estimate('later', '2026-06-01T00:59:00.000Z');
  const first = estimate('first', '2026-06-01T00:10:00.000Z');
  const future = estimate('future', '2026-06-01T01:00:30.000Z');
  const { services: operations } = fakeUsage({
    operations: [{ operationId: OPERATION, attempts: [later, first, future] }],
    now: () => new Date(at.now),
  });
  const claim = async (limit: number) => {
    const claimed = await operations.finance.financeTransaction(db, (tx, fin) =>
      operations.settlement.claimReconciliations(tx, fin, {
        provider: 'provider',
        limit,
        claimSeconds: 60,
      }),
    );
    assert.ok(claimed.status === 'committed');
    assert.ok(claimed.value.status === 'claimed');
    return claimed.value.attempts.map((a) => a.effectId);
  };
  const postpone = (attemptId: string) =>
    operations.finance.financeTransaction(db, (tx, fin) =>
      operations.settlement.postponeReconciliation(tx, fin, { attemptId }),
    );
  assert.deepEqual(await claim(1), ['first']);
  at.now += 1_000;
  assert.deepEqual(await claim(5), ['later']);
  at.now += 60_000;
  assert.deepEqual(await claim(5), ['future', 'first', 'later']);
  assert.deepEqual(await postpone(first.attemptId), {
    status: 'committed',
    value: { status: 'postponed', readAfter: '2026-06-01T02:02:02.000Z' },
  });
  at.now = Date.parse('2026-06-02T00:00:00.000Z');
  assert.deepEqual(await postpone(first.attemptId), {
    status: 'committed',
    value: { status: 'ended' },
  });
  assert.deepEqual((await claim(5)).sort(), ['future', 'later']);
});

it('USG-54 the real services are created apart from any fake', () => {
  const { services } = fakeUsage();
  assert.deepEqual(
    Object.keys(createUsageServices()).sort(),
    Object.keys(services).sort(),
  );
});

it('USG-72 a told answer replaces the ledger’s as often as it was told to, and every call is seen', async () => {
  const seen: string[] = [];
  const usage = fakeUsage({
    operations: [held],
    onCall: (name) => seen.push(name),
  });
  const { services: operations } = usage;
  usage.answer('authorizeAttempt', refusal, 1);
  usage.answer('financeTransaction', { status: 'denied', reason: 'busy' }, 1);
  const authorize = () =>
    operations.finance.financeTransaction(db, (tx, fin) =>
      operations.attempts.authorizeAttempt(tx, fin, ask),
    );
  assert.deepEqual(await authorize(), { status: 'denied', reason: 'busy' });
  assert.deepEqual(await authorize(), { status: 'committed', value: refusal });
  assert.equal(usage.operation(OPERATION)?.attempts[0]?.state, 'reserved');
  assert.deepEqual(await authorize(), {
    status: 'committed',
    value: { status: 'authorized' },
  });
  assert.equal(usage.operation(OPERATION)?.attempts[0]?.state, 'authorized');
  assert.deepEqual(usage.inputsOf('authorizeAttempt'), [ask, ask]);
  assert.deepEqual(seen, [
    'financeTransaction',
    'financeTransaction',
    'authorizeAttempt',
    'financeTransaction',
    'authorizeAttempt',
  ]);
  assert.deepEqual(
    usage.calls.map(({ name }) => name),
    seen,
  );
});

it('USG-72 an answer may be an error, or depend on the input and on the fake’s own', async () => {
  const usage = fakeUsage({ operations: [held] });
  const { services: operations } = usage;
  usage.answer('readOperation', new Error('unreadable'), 1);
  usage.answer('readOperation', async (by, proceed) => {
    await Promise.resolve();
    return 'taskKey' in by ? undefined : proceed();
  });
  const read = () =>
    operations.reports.readOperation(db, { operationId: OPERATION });
  await assert.rejects(read(), /unreadable/);
  assert.equal((await read())?.operationId, OPERATION);
  assert.equal(
    await operations.reports.readOperation(db, {
      taskKey: `task/${OPERATION}`,
    }),
    undefined,
  );
});

it('USG-72 an answer nobody asked for, or asked for too seldom, fails the case that told it', () => {
  const answers = new ToldAnswers();
  answers.tell('lockPayer', { status: 'denied', reason: 'payer_missing' });
  answers.tell('authorizeAttempt', refusal, 2);
  answers.take('authorizeAttempt', ask);
  assert.throws(() => {
    answers.verify();
  }, /lockPayer: asked 0 of 1 times\s+authorizeAttempt: asked 1 of 2 times/);
  answers.take('lockPayer', 'user-1');
  answers.take('authorizeAttempt', ask);
  assert.doesNotThrow(() => {
    answers.verify();
  });
});

it('USG-72 the fake itself registers that check for the end of the case', () => {
  const checks: (() => void)[] = [];
  vi.mocked(atCaseEnd).mockImplementationOnce((check) => {
    checks.push(check);
  });
  fakeUsage().answer('lockPayer', {
    status: 'denied',
    reason: 'payer_missing',
  });
  assert.equal(checks.length, 1);
  assert.throws(() => {
    checks[0]?.();
  }, /lockPayer: asked 0 of 1 times/);
});

it('USG-44 USG-72 a commit the case’s database loses is unknown and leaves nothing', async () => {
  const lost = scriptedDatabase([
    { statement: 'commit', answer: new Error('connection lost') },
  ]);
  const usage = fakeUsage({ operations: [held] });
  const { services: operations } = usage;
  assert.deepEqual(
    await operations.finance.financeTransaction(lost.db, (tx, fin) =>
      operations.attempts.authorizeAttempt(tx, fin, ask),
    ),
    { status: 'commitUnknown' },
  );
  assert.equal(usage.operation(OPERATION)?.attempts[0]?.state, 'reserved');
});

it('USG-20 USG-72 a deadline passes only by the clock a case gives', async () => {
  const deadline = '2026-06-01T12:00:00.000Z';
  for (const [now, expected] of [
    [undefined, { status: 'authorized' }],
    [
      () => new Date(deadline),
      { status: 'denied', reason: 'operation_expired' },
    ],
  ] as const) {
    const { services: operations } = fakeUsage({
      operations: [{ ...held, deadline }],
      ...(now && { now }),
    });
    assert.deepEqual(
      await operations.finance.financeTransaction(db, (tx, fin) =>
        operations.attempts.authorizeAttempt(tx, fin, ask),
      ),
      { status: 'committed', value: expected },
    );
  }
});

it('USG-35 USG-72 seeded attempts of one route share its allocation, so their cost counts once', async () => {
  const settled = (attemptId: string, item: string) => ({
    attemptId,
    attemptKey: attemptId,
    item,
    state: 'settled' as const,
    amountMicrousd: 200n,
    costUsd: '0.0001',
  });
  const { services: operations } = fakeUsage({
    operations: [
      {
        operationId: OPERATION,
        attempts: [settled('a', 'x'), settled('b', 'x'), settled('c', 'y')],
      },
    ],
  });
  const view = await operations.reports.readOperation(db, {
    operationId: OPERATION,
  });
  assert.deepEqual(
    view?.allocations.map((a) => [a.item, a.capMicrousd, a.settledMicrousd]),
    [
      ['x', 400n, 200n],
      ['y', 200n, 100n],
    ],
  );
  assert.deepEqual(
    [view.settledMicrousd, view.settledUsd, view.capMicrousd],
    [300n, '0.0003', 600n],
  );
});

const idOf = (digit: string) => `00000000-0000-4000-8000-00000000000${digit}`;

it('USG-72 the fake learns an estimate’s identity, claims what falls due together by id, and finds an operation by its task key', async () => {
  const ids = [idOf('2'), idOf('3'), idOf('1')];
  const usage = fakeUsage({
    operations: [
      {
        operationId: OPERATION,
        attempts: ids.map((attemptId) => ({
          attemptId,
          attemptKey: attemptId,
          state: 'settled' as const,
          basis: 'estimated' as const,
          endedAt: '2026-06-01T00:00:00.000Z',
        })),
      },
    ],
    now: () => new Date('2026-06-01T01:00:00.000Z'),
  });
  const { services: operations } = usage;
  assert.deepEqual(usage.inputsOf('settleAttempt'), []);
  for (const attemptId of ids) {
    await operations.finance.financeTransaction(db, (tx, fin) =>
      operations.settlement.settleAttempt(tx, fin, {
        attemptId,
        outcome: { costUsd: '0', basis: 'estimated', effectId: attemptId },
      }),
    );
  }
  const claimed = await operations.finance.financeTransaction(db, (tx, fin) =>
    operations.settlement.claimReconciliations(tx, fin, {
      provider: 'provider',
      limit: 5,
      claimSeconds: 60,
    }),
  );
  assert.ok(claimed.status === 'committed');
  assert.ok(claimed.value.status === 'claimed');
  assert.deepEqual(
    claimed.value.attempts.map((a) => a.effectId),
    [...ids].sort(),
  );
  const read = await operations.reports.readOperation(db, {
    taskKey: `task/${OPERATION}`,
  });
  assert.equal(read?.operationId, OPERATION);
});

it('USG-72 USG-73 a read that a case seeds as due without the provider’s identity fails the case', async () => {
  const { services: operations } = fakeUsage({
    operations: [
      {
        operationId: OPERATION,
        attempts: [
          {
            attemptId: ATTEMPT,
            attemptKey: 'k1',
            state: 'settled',
            basis: 'estimated',
            reconcileAfter: '2026-06-01T00:00:00.000Z',
          },
        ],
      },
    ],
    now: () => new Date('2026-06-01T01:00:00.000Z'),
  });
  await assert.rejects(
    operations.finance.financeTransaction(db, (tx, fin) =>
      operations.settlement.claimReconciliations(tx, fin, {
        provider: 'provider',
        limit: 1,
        claimSeconds: 60,
      }),
    ),
    /only of an ended attempt with its identity/,
  );
});
