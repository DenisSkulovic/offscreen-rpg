// Specification: what claiming, correcting and postponing an estimated cost read, write and refuse
// (USG-73 to USG-75), over a scripted driver; `reconciliation-decisions` proves the times.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { denied } from '../../src/transaction/refusal.rules.js';
import {
  claimReconciliations,
  correctAttempt,
  postponeReconciliation,
} from '../fixtures/funded.js';
import {
  ATTEMPT,
  CLOCK,
  METERS,
  OPERATION,
  allocationRow,
  attemptRow,
  operationRow,
  reads,
  route,
  under,
  writtenTo,
} from '../fixtures/scripted-ledger.js';

const estimated = {
  state: 'settled',
  cost_usd: '0.0001',
  cost_microusd: '100',
  cost_basis: 'estimated',
  effect_id: 'gen-1',
  ended_at: '2026-12-22T09:00:00.000Z',
  reconcile_after: '2026-12-22T09:30:00.000Z',
};
const theAttempt = (values = {}) =>
  reads('usage_attempt', [ATTEMPT], [attemptRow({ ...estimated, ...values })]);
const claim = { provider: 'openrouter', limit: 10, claimSeconds: 60 };
const due = {
  attemptId: ATTEMPT,
  effectId: 'gen-1',
  ...route,
  host: null,
  amount: '200',
  endedAt: '2026-12-22T09:00:00.000000Z',
};

test('USG-73 a claim answers the due reads and moves them ahead of the next claim', async () => {
  const { answer, writes } = await under(
    [
      {
        statement: ' from "usage_attempt"',
        values: ['openrouter', 10],
        answer: [due],
      },
      { statement: 'update "usage_attempt"', values: [60, ATTEMPT] },
    ],
    (tx, fin) => claimReconciliations(tx, fin, claim),
  );
  assert.deepEqual(answer, {
    status: 'claimed',
    attempts: [
      {
        attemptId: ATTEMPT,
        effectId: 'gen-1',
        ...route,
        host: null,
        amountMicrousd: 200n,
        endedAt: due.endedAt,
      },
    ],
  });
  assert.equal(writes.length, 1);
  const none = await under(
    [{ statement: ' from "usage_attempt"', values: ['openrouter'] }],
    (tx, fin) => claimReconciliations(tx, fin, claim),
  );
  assert.deepEqual(none.answer, { status: 'claimed', attempts: [] });
  assert.deepEqual(none.writes, []);
});

test('USG-74 a reported cost replaces the estimate and moves the total by the difference', async () => {
  const { answer, writes } = await under(
    [
      theAttempt(),
      reads('usage_operation', [OPERATION], [operationRow()]),
      reads('usage_allocation', [OPERATION], [allocationRow()]),
      { statement: 'update "usage_attempt"', values: [ATTEMPT] },
      {
        ...reads(
          'usage_allocation',
          [],
          [allocationRow({ settled_microusd: '150' })],
        ),
        statement: 'update "usage_allocation"',
      },
      ...METERS,
      { statement: 'update usage_limit_window', values: [OPERATION] },
      { statement: 'insert into "usage_settlement"', values: [ATTEMPT] },
    ],
    (tx, fin) =>
      correctAttempt(tx, fin, { attemptId: ATTEMPT, costUsd: '0.00015' }),
  );
  assert.deepEqual(answer, {
    status: 'corrected',
    costMicrousd: 150n,
    deltaMicrousd: 50n,
  });
  assert.equal(writtenTo(writes, 'usage_attempt', 'cost_basis'), 'reported');
  assert.equal(
    writtenTo(writes, 'usage_allocation', 'settled_microusd'),
    '150',
  );
});

test('USG-74 a cost already reported is not corrected again, and an unsettled or unknown attempt never', async () => {
  const correct = (facts: ReturnType<typeof theAttempt>, costUsd = '0.0001') =>
    under([facts], (tx, fin) =>
      correctAttempt(tx, fin, { attemptId: ATTEMPT, costUsd }),
    );
  const reported = theAttempt({ cost_basis: 'reported' });
  const answers = [
    await correct(reported),
    await correct(reported, '0.5'),
    await correct(theAttempt({ state: 'authorized', cost_basis: null })),
    await correct(reads('usage_attempt', [ATTEMPT], [])),
  ];
  assert.deepEqual(
    answers.map(({ answer }) => answer),
    [
      { status: 'existing' },
      { status: 'conflict' },
      denied('not_settled'),
      denied('attempt_missing'),
    ],
  );
  assert.deepEqual(
    answers.flatMap(({ writes }) => writes),
    [],
  );
});

test('USG-75 a read without a cost is repeated later, and never for another identity', async () => {
  const postpone = (input = {}) =>
    under(
      [
        theAttempt(),
        CLOCK,
        { statement: 'update "usage_attempt"', values: [ATTEMPT] },
      ],
      (tx, fin) =>
        postponeReconciliation(tx, fin, { attemptId: ATTEMPT, ...input }),
    );
  // One hour after the end, so the next read is two hours after it.
  const later = await postpone();
  const readAfter = '2026-12-22T11:00:00.000Z';
  assert.deepEqual(later.answer, { status: 'postponed', readAfter });
  assert.equal(
    writtenTo(later.writes, 'usage_attempt', 'reconcile_after'),
    readAfter,
  );
  const never = await postpone({ otherIdentity: true });
  assert.deepEqual(never.answer, { status: 'ended' });
  assert.equal(
    writtenTo(never.writes, 'usage_attempt', 'reconcile_after'),
    'null',
  );
});

test('USG-73 input that is not valid is refused before anything is read', async () => {
  const attemptId = 'not-an-id';
  const answers = [
    await under([], (tx, fin) =>
      claimReconciliations(tx, fin, { ...claim, limit: 0 }),
    ),
    await under([], (tx, fin) =>
      correctAttempt(tx, fin, { attemptId, costUsd: '1' }),
    ),
    await under([], (tx, fin) =>
      postponeReconciliation(tx, fin, { attemptId }),
    ),
  ];
  for (const { answer } of answers) {
    assert.deepEqual(answer, denied('invalid_input'));
  }
});
