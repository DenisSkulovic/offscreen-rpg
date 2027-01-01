// Specification: the fake Usage of consumers' unit tests: it keeps the contract the real one keeps,
// answers what a case tells it, and shows what it was asked.
import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test, vi } from 'vitest';
import { ContractCase } from '../../test/fixtures/contract-case.js';
import { usageContract } from '../../test/fixtures/usage-contract.js';
import { createUsageServices } from '../public/composition.index.js';
import { refused } from '../transaction/refusal.rules.js';
import type { FakeUsage, FakeUsageOptions } from './fake-usage.module.js';
import { fakeUsage } from './fake-usage.module.js';

const USER = 'user-1';
const ACCOUNT = '00000000-0000-4000-8000-0000000000ac';
const OPERATION = '00000000-0000-4000-8000-0000000000b1';
const ATTEMPT = '00000000-0000-4000-8000-0000000000a1';
const FIRST = '00000000-0000-4000-8000-0000000000a2';
const LATER = '00000000-0000-4000-8000-0000000000a3';
const FUTURE = '00000000-0000-4000-8000-0000000000a4';
const NOON = '2026-06-01T12:00:00.000Z';
const HELD = {
  operationId: OPERATION,
  execution: 'exec-1',
  attempts: [{ attemptId: ATTEMPT, attemptKey: 'k1', amountMicrousd: 100n }],
};
const ASK = { attemptId: ATTEMPT, execution: 'exec-1' };
/** Where the test setup leaves what registers a check for the end of a case. */
const CASE_END = Symbol.for('@offscreen/config/case-end');
const ONE_LOST = [
  { statement: 'commit', answer: new Error('connection lost') },
];

function setup({
  given = {},
  script,
}: {
  readonly given?: FakeUsageOptions;
  readonly script?: Parameters<typeof scriptedDatabase>[0];
} = {}) {
  const { db } = scriptedDatabase(script);
  const usage: FakeUsage = fakeUsage({
    accounts: [{ userId: USER, accountId: ACCOUNT }],
    ...given,
  });
  const payer = { userId: USER, accountId: ACCOUNT };
  const subject = {
    db,
    usage: usage.services,
    payer: () => Promise.resolve(payer),
    setFrozen: (_accountId: string, frozen: boolean) => {
      usage.setFrozen(frozen);
      return Promise.resolve();
    },
  };
  return {
    usage,
    subject,
    /** Usage's calls, each in a transaction that commits. */
    calls: new ContractCase(subject, payer),
    authorize: () =>
      usage.services.finance.financeTransaction(
        db,
        { attemptId: ATTEMPT },
        (tx, fin) => usage.services.attempts.authorizeAttempt(tx, fin, ASK),
      ),
    readState: () => usage.operation(OPERATION)?.attempts[0]?.state,
    readOperation: () =>
      usage.services.reports.findOperation(db, { operationId: OPERATION }),
    claim: async (limit: number) => {
      const claimed = await usage.services.finance.financeTransaction(
        db,
        'nobody',
        (tx, fin) =>
          usage.services.settlement.claimReconciliations(tx, fin, {
            provider: 'provider',
            limit,
            claimSeconds: 60,
          }),
      );
      return claimed.kind === 'committed' && claimed.value.kind === 'claimed'
        ? claimed.value.attempts.map(({ attemptId }) => attemptId)
        : claimed;
    },
  };
}

function makeEstimate(attemptId: string, reconcileAfter: string | null) {
  return {
    attemptId,
    attemptKey: attemptId,
    state: 'settled' as const,
    basis: 'estimated' as const,
    effectId: `gen-${attemptId}`,
    costUsd: '0.0001',
    endedAt: '2026-06-01T00:00:00.000Z',
    reconcileAfter,
  };
}

/** The calls of each service by name; `finance` is a class of its own, so it lists none. */
function listCalls(services: object): readonly string[] {
  return Object.entries(services)
    .flatMap(([service, calls]: [string, object]) =>
      Object.entries(calls)
        .filter(([, call]: [string, unknown]) => typeof call === 'function')
        .map(([name]) => `${service}.${name}`),
    )
    .toSorted();
}

usageContract(() => setup().subject);

test('USG-72 the fake has the services of Usage for funded work', () => {
  const { usage } = setup();

  const names = Object.keys(usage.services).toSorted();

  expect(names).toStrictEqual(Object.keys(createUsageServices()).toSorted());
});

test('USG-72 USG-285 the fake offers every call funded work makes in a transaction', () => {
  const { usage } = setup();

  const calls = listCalls(usage.services);

  expect(calls).toStrictEqual([
    'accounts.lockPayer',
    'attempts.authorizeAttempt',
    'attempts.readAttemptClearance',
    'attempts.releaseAttempt',
    'attempts.reserveAttempt',
    'operations.bindExecution',
    'operations.checkOpening',
    'operations.closeOperation',
    'operations.openOperation',
    'operations.readDeliverability',
    'reports.findOperation',
    'settlement.claimReconciliations',
    'settlement.correctAttempt',
    'settlement.postponeReconciliation',
    'settlement.recordEffect',
    'settlement.settleAttempt',
  ]);
});

test('USG-72 seeded attempts of one route share its allocation, so their cost counts once', async () => {
  const settled = {
    state: 'settled' as const,
    amountMicrousd: 200n,
    costUsd: '0.0001',
  };
  const attempts = [
    { ...settled, attemptId: ATTEMPT, attemptKey: 'a', item: 'x' },
    { ...settled, attemptId: FIRST, attemptKey: 'b', item: 'x' },
    { ...settled, attemptId: LATER, attemptKey: 'c', item: 'y' },
  ];
  const { readOperation } = setup({
    given: { operations: [{ operationId: OPERATION, attempts }] },
  });

  const view = await readOperation();

  expect(view).toMatchObject({
    settledMicrousd: 300n,
    settledUsd: '0.0003',
    capMicrousd: 600n,
    allocations: [
      { item: 'x', capMicrousd: 400n, settledMicrousd: 200n },
      { item: 'y', capMicrousd: 200n, settledMicrousd: 100n },
    ],
  });
});

test('USG-72 a seeded operation is found by its task key', async () => {
  const { usage, subject } = setup({ given: { operations: [HELD] } });

  const view = await usage.services.reports.findOperation(subject.db, {
    taskKey: `task/${OPERATION}`,
  });

  expect(view?.operationId).toBe(OPERATION);
});

test('USG-235 a commit the database loses is unknown and leaves nothing', async () => {
  const { authorize, readState } = setup({
    given: { operations: [HELD] },
    script: ONE_LOST,
  });

  const answer = await authorize();

  expect(answer).toStrictEqual({ kind: 'commit_unknown' });
  expect(readState()).toBe('reserved');
});

test('USG-236 a told refusal replaces the ledger’s answer as often as it was told to, and changes nothing', async () => {
  const { usage, authorize, readState } = setup({
    given: { operations: [HELD] },
  });
  usage.answer('financeTransaction', refused('busy'), 1);
  usage.answer('authorizeAttempt', refused('operation_closed'), 1);

  const answers = [await authorize(), await authorize()];
  const untouched = readState();
  const own = await authorize();

  expect(answers).toStrictEqual([
    refused('busy'),
    { kind: 'committed', value: refused('operation_closed') },
  ]);
  expect(untouched).toBe('reserved');
  expect(own).toStrictEqual({
    kind: 'committed',
    value: { kind: 'authorized' },
  });
  expect(readState()).toBe('authorized');
});

test('USG-236 a told error is thrown to the caller', async () => {
  const { usage, readOperation } = setup({ given: { operations: [HELD] } });
  const error = new Error('unreadable');
  usage.answer('findOperation', error);

  const read = readOperation();

  await expect(read).rejects.toBe(error);
});

test('USG-236 a told answer may come later, by the input and the fake’s own answer', async () => {
  const { usage, subject, readOperation } = setup({
    given: { operations: [HELD] },
  });
  usage.answer('findOperation', async (by, proceed) => {
    await Promise.resolve();
    return 'taskKey' in by ? undefined : proceed();
  });

  const byId = await readOperation();
  const byKey = await usage.services.reports.findOperation(subject.db, {
    taskKey: `task/${OPERATION}`,
  });

  expect(byId?.operationId).toBe(OPERATION);
  expect(byKey).toBeUndefined();
});

test('USG-237 every call is seen with its input, a transaction before the calls made in it', async () => {
  const seen: string[] = [];
  const { usage, authorize, readOperation } = setup({
    given: { operations: [HELD], onCall: (name) => seen.push(name) },
  });

  await authorize();
  await readOperation();

  expect(usage.calls).toStrictEqual([
    { name: 'financeTransaction', input: undefined },
    { name: 'authorizeAttempt', input: ASK },
    { name: 'findOperation', input: { operationId: OPERATION } },
  ]);
  expect(seen).toStrictEqual(usage.calls.map(({ name }) => name));
  expect(usage.inputsOf('authorizeAttempt')).toStrictEqual([ASK]);
  expect(usage.inputsOf('settleAttempt')).toStrictEqual([]);
});

test('USG-238 the end of the case fails when a told answer was never asked for', () => {
  const checks: (() => unknown)[] = [];
  vi.stubGlobal(CASE_END, (check: () => unknown) => checks.push(check));
  const { usage } = setup();
  usage.answer('lockPayer', refused('payer_missing'));

  const endCase = () => checks.map((check) => check());

  expect(endCase).toThrow('lockPayer: asked 0 of 1 times');
});

test('USG-239 the fake opens what no limit allows, and refuses by a limit only when told', async () => {
  const { usage, calls } = setup();
  const allocations = [
    {
      source: 'llm',
      provider: 'openrouter',
      item: 'model-a',
      maxMicrousd: 9_000_000_000_000_000n,
    },
  ];
  const refusal = refused('account_limit_exceeded');

  const opened = await calls.open({ allocations });
  usage.answer('openOperation', refusal);
  const told = await calls.open({ allocations });

  expect(opened.kind).toBe('opened');
  expect(told).toStrictEqual(refusal);
});

test.each([
  { clock: 'no clock', now: undefined, answer: { kind: 'authorized' } },
  {
    clock: 'a clock at the deadline',
    now: () => new Date(NOON),
    answer: refused('operation_expired'),
  },
])(
  'USG-20 USG-72 with $clock an authorization answers $answer.kind',
  async ({ now, answer }) => {
    const { authorize } = setup({
      given: {
        operations: [{ ...HELD, deadline: NOON }],
        ...(now !== undefined && { now }),
      },
    });

    const authorized = await authorize();

    expect(authorized).toStrictEqual({ kind: 'committed', value: answer });
  },
);

test('USG-73 USG-173 the longest due record is claimed first, by the case’s own time, and falls due again when its claim ends', async () => {
  const at = { now: Date.parse('2026-06-01T01:00:00.000Z') };
  const attempts = [
    makeEstimate(LATER, '2026-06-01T00:59:00.000Z'),
    makeEstimate(FIRST, '2026-06-01T00:10:00.000Z'),
    makeEstimate(FUTURE, '2026-06-01T01:00:30.000Z'),
  ];
  const { claim } = setup({
    given: {
      operations: [{ operationId: OPERATION, attempts }],
      now: () => new Date(at.now),
    },
  });

  const one = await claim(1);
  at.now += 1000;
  const others = await claim(5);
  at.now += 60_000;
  const again = await claim(5);

  expect([one, others, again]).toStrictEqual([
    [FIRST],
    [LATER],
    [FUTURE, FIRST, LATER],
  ]);
});

test('USG-75 USG-186 a read is postponed by the time since the call ended, and reads end after a day', async () => {
  const at = { now: Date.parse('2026-06-01T01:01:01.000Z') };
  const attempts = [makeEstimate(ATTEMPT, '2026-06-01T01:01:01.000Z')];
  const { calls, claim } = setup({
    given: {
      operations: [{ operationId: OPERATION, attempts }],
      now: () => new Date(at.now),
    },
  });

  const postponed = await calls.postpone(ATTEMPT);
  at.now = Date.parse('2026-06-02T00:00:00.000Z');
  const ended = await calls.postpone(ATTEMPT);
  const claimed = await claim(5);

  expect(postponed).toStrictEqual({
    kind: 'postponed',
    readAfter: '2026-06-01T02:02:02.000Z',
  });
  expect(ended).toStrictEqual({ kind: 'ended' });
  expect(claimed).toStrictEqual([]);
});

test('USG-72 records that fall due together are claimed in the order of their attempts', async () => {
  const due = '2026-06-01T00:00:00.000Z';
  const attempts = [LATER, FUTURE, FIRST].map((id) => makeEstimate(id, due));
  const { claim } = setup({
    given: {
      operations: [{ operationId: OPERATION, attempts }],
      now: () => new Date(NOON),
    },
  });

  const claimed = await claim(5);

  expect(claimed).toStrictEqual([FIRST, LATER, FUTURE]);
});

test('USG-72 a read that a case seeds as due without the provider’s identity fails the case', async () => {
  const attempts = [
    { ...makeEstimate(ATTEMPT, '2026-06-01T00:00:00.000Z'), effectId: null },
  ];
  const { claim } = setup({
    given: {
      operations: [{ operationId: OPERATION, attempts }],
      now: () => new Date(NOON),
    },
  });

  const claimed = claim(1);

  await expect(claimed).rejects.toThrow(
    'only of an ended attempt with its identity',
  );
});
