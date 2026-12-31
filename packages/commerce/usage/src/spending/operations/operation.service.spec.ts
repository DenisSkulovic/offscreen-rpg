import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import {
  ELAPSED,
  makeClosing,
  makeDeliveryRead,
  makeAdmittedReads,
  makeLimitReads,
  makeOpeningReads,
  makeStatesRead,
  makeTaskRead,
  OPENING_WRITES,
  WINDOW_INSERT,
} from '../../../test/fixtures/operation-statements.js';
import {
  ACCOUNT,
  AT,
  CLOCK_READ,
  DEADLINE,
  EXECUTION,
  makeAllocationRow,
  makeAttemptRow,
  makeHeadroomReads,
  makeHeldMoves,
  makeOperationLock,
  makeOpenCount,
  makeOperationRow,
  makePayerFind,
  makePayerReads,
  makeRead,
  OPERATION,
  OPERATION_UPDATE,
  ROUTE,
} from '../../../test/fixtures/scripted-ledger.js';
import {
  callOperations,
  makeOperationParts,
  openLedger,
} from '../../../test/fixtures/spending-calls.js';
import { afterLock, underLock } from '../../../test/fixtures/under-lock.js';
import { OperationService } from './operation.service.js';

const NEW_ALLOCATION = {
  operation_id: OPERATION,
  settled_microusd: 0n,
  reserved_microusd: 0n,
};
const MISSING = { kind: 'refused', code: 'operation_missing' } as const;

function setup(script: readonly ExpectedStatement[] = []) {
  const { db, ...ledger } = openLedger(script);
  const service = new OperationService(...makeOperationParts());
  return {
    ...ledger,
    operationService: callOperations({ service, db, lock: underLock }),
    afterItsLock: callOperations({ service, db, lock: afterLock }),
  };
}

test('USG-9 USG-63 USG-64 USG-103 USG-106 USG-113 USG-114 an admitted operation is written with its allocations, the window it starts and its holds, as of the one admission time', async () => {
  const { operationService, queries, writes, moves } = setup([
    ...makeAdmittedReads(),
    WINDOW_INSERT,
    ...OPENING_WRITES,
  ]);

  const answer = await operationService.openOperation();

  expect(answer).toStrictEqual({ kind: 'opened', operationId: OPERATION });
  expect(queries()[0]?.text).toContain('clock_timestamp()');
  const id = writes()[0]?.row.id;
  expect(id).toMatch(/^[\da-f-]{36}$/);
  expect(writes()).toStrictEqual([
    {
      write: 'insert usage_operation',
      row: {
        id,
        task_key: 'task-1',
        mode: 'scripted',
        account_id: ACCOUNT,
        cap_microusd: 1000n,
        max_attempts: 3,
        attempt_count: 0,
        execution: 'default',
        deadline: DEADLINE,
        opened_at: AT,
        opened_day: `(${AT}::timestamptz AT TIME ZONE Europe/Vilnius)::date`,
        closed_at: 'default',
        outcome: 'default',
        actor_id: 'actor',
        purpose: 'opening',
        story_id: null,
      },
    },
    {
      write: 'insert usage_operation_window',
      row: { operation_id: OPERATION, limit_id: ELAPSED, starts_at: AT },
    },
    {
      write: 'insert usage_allocation',
      row: { ...NEW_ALLOCATION, ...ROUTE, cap_microusd: 1000n },
    },
  ]);
  expect(moves()).toStrictEqual(makeHeldMoves({ held: 1000n }));
});

test('USG-9 USG-64 USG-106 an operation joins the window that is current, and every allocation of it is written and held', async () => {
  const started = '2026-12-22T09:30:00.000000Z';
  const other = { ...ROUTE, item: 'another-model' };
  const { operationService, writes, moves } = setup([
    ...makeAdmittedReads(started),
    ...OPENING_WRITES,
  ]);

  const answer = await operationService.openOperation({
    allocations: [
      { ...ROUTE, maxMicrousd: 600n },
      { ...other, maxMicrousd: 400n },
    ],
  });

  expect(answer).toStrictEqual({ kind: 'opened', operationId: OPERATION });
  expect(writes().slice(1)).toStrictEqual([
    {
      write: 'insert usage_operation_window',
      row: { operation_id: OPERATION, limit_id: ELAPSED, starts_at: started },
    },
    {
      write: 'insert usage_allocation',
      row: { ...NEW_ALLOCATION, ...other, cap_microusd: 400n },
    },
    {
      write: 'insert usage_allocation',
      row: { ...NEW_ALLOCATION, ...ROUTE, cap_microusd: 600n },
    },
  ]);
  expect(moves()).toStrictEqual([
    ...makeHeldMoves({ held: 400n }),
    ...makeHeldMoves({ held: 600n }),
  ]);
});

test.each([
  { code: 'payer_missing', reads: makePayerReads('missing') },
  { code: 'frozen', reads: makePayerReads('account') },
  { code: 'frozen', reads: makePayerReads('platform') },
  {
    code: 'account_limit_exceeded',
    reads: [...makePayerReads(), ...makeLimitReads({ allowance: 4999 })],
  },
  {
    code: 'too_many_open',
    reads: [...makePayerReads(), ...makeLimitReads(), makeOpenCount(3)],
  },
])(
  'USG-10 USG-12 USG-13 USG-70 USG-104 USG-118 USG-120 USG-124 USG-287 an opening and a check of headroom refused with $code write nothing',
  async ({ code, reads }) => {
    const opening = setup(makeOpeningReads(reads));
    const headroom = setup([CLOCK_READ, ...makeHeadroomReads(code, reads)]);

    const answers = [
      await opening.operationService.openOperation(),
      await headroom.operationService.checkHeadroom(),
    ];

    const refusal = { kind: 'refused', code };
    expect(answers).toStrictEqual([refusal, refusal]);
    expect([...opening.writes(), ...headroom.writes()]).toStrictEqual([]);
  },
);

test('USG-12 USG-104 USG-124 USG-286 allocations that fit have headroom, which only reads and locks nothing', async () => {
  const { operationService, queries } = setup([
    CLOCK_READ,
    makePayerFind(),
    ...makePayerReads(),
    ...makeLimitReads(),
    makeOpenCount(2),
  ]);

  const answer = await operationService.checkHeadroom();

  expect(answer).toStrictEqual({ kind: 'ok' });
  expect(
    queries().map(({ text }) => text.trim().slice(0, 6).toLowerCase()),
  ).toStrictEqual(Array(9).fill('select'));
  expect(
    queries().filter(({ text }) => /for update|advisory/i.test(text)),
  ).toStrictEqual([]);
});

test.each([
  {
    asked: {},
    sameDeadline: true,
    expected: { kind: 'existing', operationId: OPERATION },
  },
  {
    asked: { maxAttempts: 4 },
    sameDeadline: true,
    expected: { kind: 'conflict' },
  },
  { asked: {}, sameDeadline: false, expected: { kind: 'conflict' } },
])(
  'USG-11 USG-104 USG-121 USG-122 USG-197 a used task key asked with $asked, its deadline the same: $sameDeadline, is $expected.kind, also under a freeze, and writes nothing',
  async ({ asked, sameDeadline, expected }) => {
    // Neither the payer nor a limit is read.
    const { operationService, writes } = setup([
      CLOCK_READ,
      makeTaskRead({ sameDeadline }),
      makeRead(
        /from "usage_allocation" where "usage_allocation"."operation_id" = \$1$/,
        [OPERATION],
        [makeAllocationRow()],
      ),
    ]);

    const answer = await operationService.openOperation(asked);

    expect(answer).toStrictEqual(expected);
    expect(writes()).toStrictEqual([]);
  },
);

test('USG-14 an open operation is bound to the execution it is given', async () => {
  const { operationService, writes } = setup([
    makeOperationLock({ execution: null }),
    OPERATION_UPDATE,
  ]);

  const answer = await operationService.bindExecution();

  expect(answer).toStrictEqual({ kind: 'bound' });
  expect(writes()).toStrictEqual([
    {
      write: 'update usage_operation',
      row: { id: OPERATION, execution: EXECUTION },
    },
  ]);
});

/** 1,000 was allocated and 100 is settled, so 900 was held; what stays held is reserved. */
test.each([
  {
    outcome: 'failed',
    released: [makeAttemptRow()],
    reserved: [0n],
    held: -900n,
  },
  { outcome: 'delivered', released: [], reserved: [], held: -700n },
] as const)(
  'USG-33 USG-197 USG-199 USG-200 an operation closed as $outcome releases its reserved attempts alone and holds only what is authorized',
  async ({ outcome, released, reserved, held }) => {
    const { operationService, writes, moves } = setup(
      makeClosing(outcome, released),
    );

    const answer = await operationService.closeOperation({ outcome });

    expect(answer).toStrictEqual({ kind: 'closed' });
    expect(writes()).toStrictEqual([
      {
        write: 'update usage_attempt',
        row: {
          operation_id: OPERATION,
          'was state': 'reserved',
          state: 'released',
          ended_at: 'now()',
        },
      },
      {
        write: 'update usage_operation',
        row: { id: OPERATION, closed_at: 'now()', outcome },
      },
      ...reserved.map((amount) => ({
        write: 'update usage_allocation',
        row: { operation_id: OPERATION, ...ROUTE, reserved_microusd: amount },
      })),
    ]);
    expect(moves()).toStrictEqual(makeHeldMoves({ held }));
  },
);

test.each([
  { method: 'bindExecution', operation: {}, expected: { kind: 'bound' } },
  {
    method: 'bindExecution',
    operation: { execution: 'other' },
    expected: { kind: 'conflict' },
  },
  {
    method: 'bindExecution',
    operation: { execution: null, closed_at: AT },
    expected: { kind: 'refused', code: 'operation_closed' },
  },
  { method: 'bindExecution', operation: 'none', expected: MISSING },
  {
    method: 'closeOperation',
    operation: { closed_at: AT, outcome: 'failed' },
    expected: { kind: 'closed' },
  },
  {
    method: 'closeOperation',
    operation: { closed_at: AT, outcome: 'delivered' },
    expected: { kind: 'conflict' },
  },
  {
    method: 'closeOperation',
    operation: { execution: 'other' },
    expected: { kind: 'refused', code: 'execution_mismatch' },
  },
  {
    method: 'closeOperation',
    operation: { execution: null },
    expected: { kind: 'refused', code: 'execution_mismatch' },
  },
  { method: 'closeOperation', operation: 'none', expected: MISSING },
] as const)(
  'USG-14 USG-125 USG-126 USG-127 USG-201 USG-202 USG-272 $method of the operation $operation is answered $expected and writes nothing',
  async ({ method, operation, expected }) => {
    const { operationService, writes } = setup([makeOperationLock(operation)]);

    const answer = await operationService[method]();

    expect(answer).toStrictEqual(expected);
    expect(writes()).toStrictEqual([]);
  },
);

test.each([
  {
    closed_at: null,
    states: ['settled', 'released'],
    expected: { kind: 'clear' },
  },
  {
    closed_at: null,
    states: ['settled', 'authorized', 'reserved'],
    expected: {
      kind: 'blocked',
      reasons: ['attempt_reserved', 'attempt_authorized'],
    },
  },
  { closed_at: AT, states: ['authorized'], expected: { kind: 'closed' } },
])(
  'USG-58 USG-197 USG-206 USG-207 an operation closed at $closed_at with attempts $states is $expected.kind, and neither a freeze nor a cost is read',
  async ({ closed_at, states, expected }) => {
    const { operationService } = setup([
      makeDeliveryRead([makeOperationRow({ closed_at })]),
      makeStatesRead(states),
    ]);

    const answer = await operationService.readDeliverability();

    expect(answer).toStrictEqual(expected);
  },
);

test('USG-208 an operation that does not exist is absent', async () => {
  const { operationService } = setup([makeDeliveryRead([])]);

  const answer = await operationService.readDeliverability();

  expect(answer).toStrictEqual({ kind: 'absent' });
});

test('USG-46 USG-120 USG-269 input that is not valid is refused before a row is read', async () => {
  const { operationService, queries } = setup([{ ...CLOCK_READ, times: 2 }]);

  const answers = [
    await operationService.openOperation({ allocations: [] }),
    await operationService.checkHeadroom({ allocations: [] }),
    await operationService.bindExecution({ operationId: 'not-an-id' }),
    await operationService.closeOperation({ operationId: 'not-an-id' }),
    await operationService.readDeliverability({ operationId: 'not-an-id' }),
  ];

  const invalid = { kind: 'refused', code: 'invalid_input' };
  expect(answers).toStrictEqual([invalid, invalid, invalid, invalid, invalid]);
  // The time of the opening and of the check.
  expect(queries()).toHaveLength(2);
});

test.each([
  { method: 'openOperation' },
  { method: 'bindExecution' },
  { method: 'closeOperation' },
  { method: 'readDeliverability' },
] as const)(
  'USG-44 $method outside its finance transaction is a defect and asks nothing',
  async ({ method }) => {
    const { afterItsLock, queries } = setup();

    const call = afterItsLock[method]();

    await expect(call).rejects.toThrow('outside its financeTransaction');
    expect(queries()).toStrictEqual([]);
  },
);
