import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import {
  AT,
  ATTEMPT,
  ATTEMPT_INSERT,
  ATTEMPT_UPDATE,
  makeAllocationLock,
  makeAllocationUpdate,
  makeAttemptKeyRead,
  makeAttemptLock,
  makeAttemptRow,
  makeClearanceRead,
  makeDisownedReads,
  makeOperationLock,
  makePayerReads,
  OPERATION,
  OPERATION_UPDATE,
  ROUTE,
  UNSAID_BY_RESERVATION,
} from '../../../test/fixtures/scripted-ledger.js';
import type { StandingInTheWay } from '../../../test/fixtures/scripted-ledger.js';
import {
  callAttempts,
  openLedger,
} from '../../../test/fixtures/spending-calls.js';
import { afterLock, underLock } from '../../../test/fixtures/under-lock.js';
import { AccountRepository } from '../../allowance/accounts/account.repository.js';
import { AccountService } from '../../allowance/accounts/account.service.js';
import { FinanceLockRepository } from '../../transaction/finance-lock.repository.js';
import { AllocationRepository } from '../operations/allocation.repository.js';
import { OperationRepository } from '../operations/operation.repository.js';
import { AttemptRepository } from './attempt.repository.js';
import { AttemptService } from './attempt.service.js';

const MISMATCH = { kind: 'refused', code: 'reservation_mismatch' };

/** No meter is scripted: a reservation and a release leave what the operation holds as it is. */
function setup(script: readonly ExpectedStatement[] = []) {
  const { db, ...ledger } = openLedger(script);
  const service = new AttemptService(
    new AttemptRepository(),
    new OperationRepository(),
    new AllocationRepository(),
    new AccountService(new AccountRepository(), new FinanceLockRepository()),
  );
  return {
    ...ledger,
    attemptService: callAttempts({ service, db, lock: underLock }),
    afterItsLock: callAttempts({ service, db, lock: afterLock }),
  };
}

test.each([
  { host: 'host-a', stored: 'host-a' },
  { host: undefined, stored: null },
])(
  'USG-16 USG-128 USG-129 USG-278 a call on the host $host is recorded with its route and quote, held in its allocation and counted',
  async ({ host, stored }) => {
    const { attemptService, writes } = setup([
      makeOperationLock(),
      makeAttemptKeyRead('none'),
      makeAllocationLock(),
      ...makePayerReads(),
      ATTEMPT_INSERT,
      makeAllocationUpdate(),
      OPERATION_UPDATE,
    ]);

    const answer = await attemptService.reserveAttempt({ host });

    const attemptId = writes()[0]?.row.id;
    expect(attemptId).toMatch(/^[\da-f-]{36}$/);
    expect(answer).toStrictEqual({ kind: 'reserved', attemptId });
    expect(writes()).toStrictEqual([
      {
        write: 'insert usage_attempt',
        row: {
          id: attemptId,
          operation_id: OPERATION,
          attempt_key: 'call-1',
          ...ROUTE,
          host: stored,
          amount_microusd: 200n,
          state: 'reserved',
          ...UNSAID_BY_RESERVATION,
        },
      },
      {
        write: 'update usage_allocation',
        row: { operation_id: OPERATION, ...ROUTE, reserved_microusd: 400n },
      },
      {
        write: 'update usage_operation',
        row: { id: OPERATION, attempt_count: 2 },
      },
    ]);
  },
);

test.each([
  {
    code: 'execution_mismatch',
    read: makeOperationLock({ execution: 'other' }),
  },
  { code: 'execution_mismatch', read: makeOperationLock({ execution: null }) },
  { code: 'operation_missing', read: makeOperationLock('none') },
  {
    code: 'reservation_mismatch',
    asked: { expect: 'existing' as const },
    read: makeAttemptKeyRead('none'),
  },
])(
  'USG-15 USG-136 USG-138 USG-272 a reservation that its first read refuses with $code writes nothing',
  async ({ code, asked = {}, read }) => {
    const { attemptService, writes } = setup([read]);

    const answer = await attemptService.reserveAttempt(asked);

    expect(answer).toStrictEqual({ kind: 'refused', code });
    expect(writes()).toStrictEqual([]);
  },
);

test.each<StandingInTheWay>([
  { code: 'route_mismatch', allocation: 'none' },
  { code: 'operation_closed', operation: { closed_at: AT } },
  { code: 'operation_expired', operation: { expired: true } },
  { code: 'frozen', frozen: 'account' },
  { code: 'frozen', frozen: 'platform' },
  { code: 'attempts_exhausted', operation: { attempt_count: 3 } },
  { code: 'envelope_exceeded', amountMicrousd: 701n },
])(
  'USG-17 USG-70 USG-131 USG-133 USG-134 USG-135 USG-136 a reservation refused with $code writes nothing',
  async ({ code, operation, allocation, frozen, amountMicrousd = 200n }) => {
    const { attemptService, writes } = setup([
      makeOperationLock(operation),
      makeAttemptKeyRead('none'),
      makeAllocationLock(allocation),
      ...makePayerReads(frozen),
    ]);

    const answer = await attemptService.reserveAttempt({
      amountMicrousd,
    });

    expect(answer).toStrictEqual({ kind: 'refused', code });
    expect(writes()).toStrictEqual([]);
  },
);

test.each([
  { amountMicrousd: 200n, expected: { kind: 'existing', attemptId: ATTEMPT } },
  { amountMicrousd: 201n, expected: { kind: 'conflict' } },
])(
  'USG-18 USG-137 USG-197 a used key asked for $amountMicrousd is answered from its attempt, also under a freeze, and writes nothing',
  async ({ amountMicrousd, expected }) => {
    // Nothing that a freeze could refuse is read.
    const { attemptService, writes } = setup([
      makeOperationLock(),
      makeAttemptKeyRead('found'),
    ]);

    const answer = await attemptService.reserveAttempt({ amountMicrousd });

    expect(answer).toStrictEqual(expected);
    expect(writes()).toStrictEqual([]);
  },
);

test.each([
  { attempt: {}, expected: { kind: 'existing', attemptId: ATTEMPT } },
  { attempt: { state: 'authorized' }, expected: MISMATCH },
  { operation: { execution: 'other' }, expected: MISMATCH },
])(
  'USG-57 USG-138 an expected attempt $attempt of the operation $operation is answered $expected.kind, and nothing is allocated',
  async ({ attempt = {}, operation = {}, expected }) => {
    const { attemptService, writes } = setup([
      makeAttemptKeyRead('found'),
      makeAttemptLock(attempt),
      makeOperationLock(operation),
    ]);

    const answer = await attemptService.reserveAttempt({ expect: 'existing' });

    expect(answer).toStrictEqual(expected);
    expect(writes()).toStrictEqual([]);
  },
);

test('USG-19 USG-198 USG-308 an authorization shares the freeze lock before it reads the freezes, moves the reserved attempt to authorized and moves no money', async () => {
  const { attemptService, queries, writes } = setup([
    makeAttemptLock(),
    makeOperationLock(),
    ...makePayerReads(),
    ATTEMPT_UPDATE,
  ]);

  const answer = await attemptService.authorizeAttempt();

  expect(answer).toStrictEqual({ kind: 'authorized' });
  expect(writes()).toStrictEqual([
    {
      write: 'update usage_attempt',
      row: { id: ATTEMPT, state: 'authorized', authorized_at: 'now()' },
    },
  ]);
  expect(queries()[3]?.text).toContain('pg_advisory_xact_lock_shared($1)');
  expect(queries()[5]?.text).toContain('from "usage_account"');
});

test.each<StandingInTheWay>([
  { code: 'operation_expired', operation: { expired: true } },
  { code: 'operation_closed', operation: { closed_at: AT } },
  { code: 'frozen', frozen: 'account' },
  { code: 'frozen', frozen: 'platform' },
])(
  'USG-20 USG-70 USG-141 USG-142 USG-196 an authorization refused with $code leaves the attempt reserved',
  async ({ code, operation, frozen }) => {
    const { attemptService, writes } = setup([
      makeAttemptLock(),
      makeOperationLock(operation),
      ...makePayerReads(frozen),
    ]);

    const answer = await attemptService.authorizeAttempt();

    expect(answer).toStrictEqual({ kind: 'refused', code });
    expect(writes()).toStrictEqual([]);
  },
);

test('USG-139 a second authorization is answered not_reserved and writes nothing', async () => {
  const { attemptService, writes } = setup([
    makeAttemptLock({ state: 'authorized' }),
    makeOperationLock(),
    ...makePayerReads(),
  ]);

  const answer = await attemptService.authorizeAttempt();

  expect(answer).toStrictEqual({ kind: 'not_reserved' });
  expect(writes()).toStrictEqual([]);
});

test.each([
  { state: 'reserved', input: {} },
  { state: 'authorized', input: { notSent: true } },
] as const)(
  'USG-21 USG-143 USG-144 USG-197 the release of a $state attempt with $input returns its amount to its operation, whatever a freeze says',
  async ({ state, input }) => {
    const { attemptService, writes } = setup([
      makeAttemptLock({ state }),
      makeOperationLock(),
      ATTEMPT_UPDATE,
      makeAllocationLock(),
      makeAllocationUpdate(),
    ]);

    const answer = await attemptService.releaseAttempt(input);

    expect(answer).toStrictEqual({ kind: 'released' });
    expect(writes()).toStrictEqual([
      {
        write: 'update usage_attempt',
        row: { id: ATTEMPT, state: 'released', ended_at: 'now()' },
      },
      {
        write: 'update usage_allocation',
        row: { operation_id: OPERATION, ...ROUTE, reserved_microusd: 0n },
      },
    ]);
  },
);

test.each([
  { attempt: { state: 'authorized' }, input: {} },
  {
    attempt: { state: 'authorized', effect_id: 'gen-1' },
    input: { notSent: true },
  },
  { attempt: { state: 'released' }, input: { notSent: true } },
] as const)(
  'USG-145 USG-146 an attempt $attempt is not released with $input, and nothing is written',
  async ({ attempt, input }) => {
    const { attemptService, writes } = setup([
      makeAttemptLock(attempt),
      makeOperationLock(),
    ]);

    const answer = await attemptService.releaseAttempt(input);

    expect(answer).toStrictEqual({ kind: 'not_reserved' });
    expect(writes()).toStrictEqual([]);
  },
);

test.each([
  { method: 'authorizeAttempt', code: 'execution_mismatch' },
  { method: 'releaseAttempt', code: 'execution_mismatch' },
  { method: 'authorizeAttempt', code: 'attempt_missing' },
  { method: 'releaseAttempt', code: 'attempt_missing' },
] as const)(
  'USG-15 USG-273 $method refused with $code writes nothing',
  async ({ method, code }) => {
    const { attemptService, writes } = setup(makeDisownedReads(code));

    const answer = await attemptService[method]();

    expect(answer).toStrictEqual({ kind: 'refused', code });
    expect(writes()).toStrictEqual([]);
  },
);

test('USG-260 the release of an attempt whose allocation is lost is a defect, and its transaction is rolled back', async () => {
  const { attemptService, lastStatement } = setup([
    makeAttemptLock(),
    makeOperationLock(),
    ATTEMPT_UPDATE,
    makeAllocationLock('none'),
  ]);

  const release = attemptService.releaseAttempt();

  await expect(release).rejects.toThrow('without its allocation');
  expect(lastStatement()).toBe('rollback');
});

test('USG-46 USG-269 USG-136 input that is not valid is refused before anything is asked', async () => {
  const { attemptService, queries } = setup();

  const answers = [
    await attemptService.reserveAttempt({ attemptKey: '' }),
    await attemptService.authorizeAttempt({ execution: '' }),
    await attemptService.releaseAttempt({ execution: '' }),
    await attemptService.readAttemptClearance({ operationId: 'not-an-id' }),
  ];

  const invalid = { kind: 'refused', code: 'invalid_input' };
  expect(answers).toStrictEqual([invalid, invalid, invalid, invalid]);
  expect(queries()).toStrictEqual([]);
});

test.each([
  {
    state: 'settled',
    kind: 'clear',
    cost: { cost_microusd: '150', effect_id: 'gen-1' },
    settlement: { costMicrousd: 150n, effectId: 'gen-1' },
  },
  { state: 'authorized', kind: 'pending', cost: {}, settlement: null },
])(
  'USG-56 USG-197 USG-203 a $state attempt is $kind, found by its operation, key and binding, and neither the payer nor the closure is read',
  async ({ state, kind, cost, settlement }) => {
    const { attemptService, queries } = setup([
      makeClearanceRead([makeAttemptRow({ state, ...cost })]),
    ]);

    const answer = await attemptService.readAttemptClearance();

    expect(answer).toStrictEqual({
      kind,
      attemptId: ATTEMPT,
      state,
      amountMicrousd: 200n,
      settlement,
    });
    expect(queries()).toHaveLength(1);
    expect(queries()[0]?.text).not.toContain('closed_at');
  },
);

test('USG-204 an attempt that is not found is absent', async () => {
  const { attemptService } = setup([makeClearanceRead([])]);

  const answer = await attemptService.readAttemptClearance();

  expect(answer).toStrictEqual({ kind: 'absent' });
});

test.each([
  { method: 'reserveAttempt' },
  { method: 'authorizeAttempt' },
  { method: 'releaseAttempt' },
  { method: 'readAttemptClearance' },
] as const)(
  'USG-44 $method outside its finance transaction is a defect and asks nothing',
  async ({ method }) => {
    const { afterItsLock, queries } = setup();

    const call = afterItsLock[method]();

    await expect(call).rejects.toThrow('outside its financeTransaction');
    expect(queries()).toStrictEqual([]);
  },
);
