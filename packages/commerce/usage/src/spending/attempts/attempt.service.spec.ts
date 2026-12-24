// Specification: what reserving, authorizing, releasing and clearing one provider call read, write
// and refuse (USG-16 to USG-21, USG-56, USG-57), over a scripted driver; `attempt.rules.spec`
// proves the decisions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AccountRepository } from '../../allowance/accounts/account.repository.js';
import { AccountService } from '../../allowance/accounts/account.service.js';
import { MeterRepository } from '../../allowance/meters/meter.repository.js';
import { AllocationRepository } from '../operations/allocation.repository.js';
import { OperationRepository } from '../operations/operation.repository.js';
import { denied } from '../../transaction/refusal.rules.js';
import { AttemptRepository } from './attempt.repository.js';
import { AttemptService } from './attempt.service.js';
import {
  ATTEMPT,
  EXECUTION,
  OPERATION,
  allocationRow,
  attemptRow,
  operationRow,
  payerFacts,
  reads,
  route,
  under,
  writtenTo,
} from '../../../test/fixtures/scripted-ledger.js';

const service = new AttemptService(
  new AttemptRepository(),
  new OperationRepository(),
  new AllocationRepository(new MeterRepository()),
  new AccountService(new AccountRepository()),
);
const reserveAttempt = service.reserveAttempt.bind(service);
const authorizeAttempt = service.authorizeAttempt.bind(service);
const releaseAttempt = service.releaseAttempt.bind(service);
const attemptClearance = service.attemptClearance.bind(service);

const call = {
  operationId: OPERATION,
  execution: EXECUTION,
  attemptKey: 'call-1',
  ...route,
  amountMicrousd: 200n,
};

const own = { attemptId: ATTEMPT, execution: EXECUTION };

const theOperation = (values = {}) =>
  reads('usage_operation', [OPERATION], [operationRow(values)]);

const theAllocation = (values = {}) =>
  reads(
    'usage_allocation',
    [OPERATION, ...Object.values(route)],
    [allocationRow(values)],
  );

const theAttempt = (values = {}) =>
  reads('usage_attempt', [ATTEMPT], [attemptRow(values)]);

const heldUnderKey = (rows: ReturnType<typeof attemptRow>[]) =>
  reads('usage_attempt', [OPERATION, 'call-1'], rows);

const movedAllocation = (reserved: string) => ({
  ...reads(
    'usage_allocation',
    [],
    [allocationRow({ reserved_microusd: reserved })],
  ),
  statement: 'update "usage_allocation"',
});

test('USG-16 a reservation inserts its attempt, takes its amount from the allocation and is counted', async () => {
  const { answer, writes } = await under(
    [
      heldUnderKey([]),
      theOperation(),
      theAllocation(),
      ...payerFacts(),
      {
        statement: 'insert into "usage_attempt"',
        values: [OPERATION, 'call-1', 'reserved'],
      },
      movedAllocation('400'),
      { statement: 'update "usage_operation"', values: [OPERATION] },
    ],
    (tx, fin) => reserveAttempt(tx, fin, call),
  );
  assert.equal(answer.status, 'reserved');
  assert.equal(
    writtenTo(writes, 'usage_allocation', 'reserved_microusd'),
    '400',
  );
  assert.equal(writtenTo(writes, 'usage_operation', 'attempt_count'), '2');
});

test('USG-17 a refused reservation writes nothing', async () => {
  const cases = [
    [[theAllocation()], { execution: 'other' }, 'execution_mismatch', false],
    [[theAllocation(), ...payerFacts()], {}, 'envelope_exceeded', true],
    [[theAllocation(), ...payerFacts(true)], {}, 'frozen', false],
  ] as const;
  for (const [facts, operation, reason, tooMuch] of cases) {
    const bound = reason !== 'execution_mismatch';
    const { answer, writes } = await under(
      [theOperation(operation), ...(bound ? [heldUnderKey([]), ...facts] : [])],
      (tx, fin) =>
        reserveAttempt(tx, fin, {
          ...call,
          ...(tooMuch && { amountMicrousd: 701n }),
        }),
    );
    assert.deepEqual(answer, denied(reason));
    assert.deepEqual(writes, []);
  }
});

test('USG-18 a used attempt key answers its attempt again, or conflicts when the call differs', async () => {
  for (const [amountMicrousd, status] of [
    [200n, 'existing'],
    [201n, 'conflict'],
  ] as const) {
    const { answer, writes } = await under(
      [heldUnderKey([attemptRow()]), theOperation()],
      (tx, fin) => reserveAttempt(tx, fin, { ...call, amountMicrousd }),
    );
    assert.equal(answer.status, status);
    assert.deepEqual(writes, []);
  }
});

test('USG-57 verifying answers the reserved attempt, refuses a missing one and never allocates', async () => {
  const verify = (rows: ReturnType<typeof attemptRow>[]) =>
    under(
      [
        heldUnderKey(rows),
        ...(rows.length > 0 ? [theAttempt(), theOperation()] : []),
      ],
      (tx, fin) => reserveAttempt(tx, fin, { ...call, expect: 'existing' }),
    );
  const found = await verify([attemptRow()]);
  assert.deepEqual(found.answer, { status: 'existing', attemptId: ATTEMPT });
  assert.deepEqual(found.writes, []);
  const missing = await verify([]);
  assert.deepEqual(missing.answer, denied('reservation_mismatch'));
});

test('USG-19 an authorization marks a reserved attempt once', async () => {
  const first = await under(
    [
      theAttempt(),
      theOperation(),
      ...payerFacts(),
      { statement: 'update "usage_attempt"', values: [ATTEMPT] },
    ],
    (tx, fin) => authorizeAttempt(tx, fin, own),
  );
  assert.deepEqual(first.answer, { status: 'authorized' });
  assert.equal(writtenTo(first.writes, 'usage_attempt', 'state'), 'authorized');
  const again = await under(
    [theAttempt({ state: 'authorized' }), theOperation(), ...payerFacts()],
    (tx, fin) => authorizeAttempt(tx, fin, own),
  );
  assert.deepEqual(again.answer, { status: 'not_reserved' });
  assert.deepEqual(again.writes, []);
});

test('USG-20 no send is authorized after the deadline, under a freeze or for an unknown attempt', async () => {
  const expired = await under(
    [theAttempt(), theOperation({ expired: true }), ...payerFacts()],
    (tx, fin) => authorizeAttempt(tx, fin, own),
  );
  assert.deepEqual(expired.answer, denied('operation_expired'));
  const frozen = await under(
    [theAttempt(), theOperation(), ...payerFacts(true)],
    (tx, fin) => authorizeAttempt(tx, fin, own),
  );
  assert.deepEqual(frozen.answer, denied('frozen'));
  const unknown = await under(
    [reads('usage_attempt', [ATTEMPT], [])],
    (tx, fin) => authorizeAttempt(tx, fin, own),
  );
  assert.deepEqual(unknown.answer, denied('attempt_missing'));
  assert.deepEqual(
    [...expired.writes, ...frozen.writes, ...unknown.writes],
    [],
  );
});

test('USG-21 a release returns the amount to the allocation; an authorized call needs proof of no send', async () => {
  const released = await under(
    [
      theAttempt(),
      theOperation(),
      theAllocation(),
      { statement: 'update "usage_attempt"', values: [ATTEMPT] },
      movedAllocation('0'),
    ],
    (tx, fin) => releaseAttempt(tx, fin, own),
  );
  assert.deepEqual(released.answer, { status: 'released' });
  assert.equal(
    writtenTo(released.writes, 'usage_attempt', 'state'),
    'released',
  );
  assert.equal(
    writtenTo(released.writes, 'usage_allocation', 'reserved_microusd'),
    '0',
  );
  const sent = await under(
    [theAttempt({ state: 'authorized' }), theOperation()],
    (tx, fin) => releaseAttempt(tx, fin, own),
  );
  assert.deepEqual(sent.answer, { status: 'not_reserved' });
  assert.deepEqual(sent.writes, []);
  const foreign = await under(
    [theAttempt(), theOperation({ execution: 'other' })],
    (tx, fin) => releaseAttempt(tx, fin, own),
  );
  assert.deepEqual(foreign.answer, denied('execution_mismatch'));
});

test('USG-38 an attempt whose allocation is lost fails as a whole', async () => {
  await assert.rejects(
    under(
      [
        theAttempt(),
        theOperation(),
        reads('usage_allocation', [OPERATION], []),
        { statement: 'update "usage_attempt"', values: [ATTEMPT] },
      ],
      (tx, fin) => releaseAttempt(tx, fin, own),
    ),
    /without its allocation/,
  );
});

test('USG-16 input that is not valid is refused before anything is read', async () => {
  for (const ask of [
    under([], (tx, fin) =>
      reserveAttempt(tx, fin, { ...call, attemptKey: '' }),
    ),
    under([], (tx, fin) =>
      authorizeAttempt(tx, fin, { ...own, execution: '' }),
    ),
    under([], (tx, fin) => releaseAttempt(tx, fin, { ...own, execution: '' })),
  ]) {
    assert.deepEqual((await ask).answer, denied('invalid_input'));
  }
});

test('USG-56 one attempt is clear once settled, found by its key and its operation’s execution', async () => {
  const { answer } = await under(
    [
      reads(
        'usage_attempt',
        [OPERATION, 'call-1', EXECUTION],
        [
          attemptRow({
            state: 'settled',
            cost_microusd: '150',
            effect_id: 'gen-1',
          }),
        ],
      ),
    ],
    (tx, fin) =>
      attemptClearance(tx, fin, {
        operationId: OPERATION,
        attemptKey: 'call-1',
        binding: EXECUTION,
      }),
  );
  assert.deepEqual(answer, {
    status: 'clear',
    attemptId: ATTEMPT,
    state: 'settled',
    amountMicrousd: 200n,
    settlement: { costMicrousd: 150n, effectId: 'gen-1' },
  });
});

test('USG-56 a clearance read of input that is not valid is refused before anything is read', async () => {
  const { answer } = await under([], (tx, fin) =>
    attemptClearance(tx, fin, {
      operationId: 'not-an-id',
      attemptKey: 'call-1',
      binding: EXECUTION,
    }),
  );
  assert.deepEqual(answer, denied('invalid_input'));
});
