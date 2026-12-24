// Specification: what opening, checking headroom, binding, closing and clearing an operation read,
// write and refuse (USG-9 to USG-14, USG-33, USG-58, USG-64, USG-70), over a scripted driver.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase, storedRow } from '@offscreen/db/testing';
import { usageLimit } from '../../db/tables/index.js';
import { MeterRepository } from '../../allowance/meters/meter.repository.js';
import { denied } from '../../transaction/refusal.rules.js';
import { AllocationRepository } from './allocation.repository.js';
import { OperationRepository } from './operation.repository.js';
import { OperationService } from './operation.service.js';
import {
  bindExecution,
  checkHeadroom,
  closeOperation,
  deliverability,
  financeTransaction,
  openOperation,
} from '../../../test/fixtures/funded.js';
import { LIMIT_ACCOUNT } from '../../../test/fixtures/limit-row.js';
import {
  ACCOUNT,
  AT,
  CLOCK,
  EXECUTION,
  LOCK,
  METERS,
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

const DEADLINE = '2026-12-23T10:00:00.000Z';

const SAME_DEADLINE = '"deadline" = $1::timestamptz';

const opening = {
  taskKey: 'task-1',
  mode: 'scripted' as const,
  accountId: ACCOUNT,
  allocations: [{ ...route, maxMicrousd: 1_000n }],
  maxAttempts: 3,
  deadline: DEADLINE,
  actorId: 'actor',
  purpose: 'opening',
  storyId: null,
};

const headroom = {
  accountId: ACCOUNT,
  mode: 'scripted' as const,
  allocations: opening.allocations,
};

const LIMIT = '00000000-0000-4000-8000-0000000000b1';

const ELAPSED = '00000000-0000-4000-8000-0000000000b2';

const limit = (values = {}) =>
  storedRow(usageLimit, {
    id: LIMIT,
    mode: 'scripted',
    account_id: ACCOUNT,
    window: 'lifetime',
    amount_microusd: '5000',
    version: 1,
    ...values,
  });

const limits = (rows: ReturnType<typeof limit>[]) =>
  reads('usage_limit', [ACCOUNT, 'scripted'], rows);

const meters = {
  statement: 'from usage_meter where',
  values: ['scripted', ACCOUNT],
  answer: [
    {
      id: 'm1',
      account_id: ACCOUNT,
      scope_key: '\u001f\u001f',
      settled: '4000',
      held: '0',
    },
  ],
};

const heldTask = (rows: Record<string, unknown>[]) =>
  reads('usage_operation', ['task-1'], rows);

const anOpenOperation = {
  ...reads('usage_operation', [], [operationRow()]),
  statement: 'insert into "usage_operation"',
};

test('USG-9 USG-64 an admitted operation is written with its allocations, windows and holds', async () => {
  const { answer, writes } = await under(
    [
      CLOCK,
      heldTask([]),
      ...payerFacts(),
      limits([
        limit(),
        limit({
          id: ELAPSED,
          window: 'elapsed',
          duration_minutes: 60,
          amount_microusd: '1000',
        }),
      ]),
      meters,
      { statement: 'from usage_limit_window', values: [AT, ELAPSED] },
      anOpenOperation,
      {
        statement: 'insert into "usage_allocation"',
        values: [...Object.values(route)],
      },
      {
        statement: 'insert into usage_limit_window',
        values: [ELAPSED, AT, 60],
      },
      {
        statement: 'insert into "usage_operation_window"',
        values: [ELAPSED, AT],
      },
      ...METERS,
    ],
    (tx, fin) => openOperation(tx, fin, opening),
  );
  assert.deepEqual(answer, { status: 'opened', operationId: OPERATION });
  const held = writes.filter(({ text }) =>
    text.includes('update usage_meter m'),
  );
  assert.equal(held.length, 2);
  assert.ok(held.every(({ values }) => values.map(String).includes('1000')));
});

test('USG-10 USG-12 an operation over a limit, or of a frozen payer, is refused and writes nothing', async () => {
  const over = await under(
    [
      CLOCK,
      heldTask([]),
      ...payerFacts(),
      limits([limit({ amount_microusd: '4999' })]),
      meters,
    ],
    (tx, fin) => openOperation(tx, fin, opening),
  );
  assert.deepEqual(over.answer, denied('account_limit_exceeded'));
  assert.deepEqual(over.writes, []);
  const check = await under(
    [CLOCK, ...payerFacts(), limits([limit()]), meters],
    (tx, fin) => checkHeadroom(tx, fin, headroom),
  );
  assert.deepEqual(check.answer, { status: 'ok' });
  assert.deepEqual(check.writes, []);
});

test('USG-11 a used task key answers its operation, or conflicts when the request differs', async () => {
  const held = {
    ...operationRow({
      actor_id: 'actor',
      purpose: 'opening',
      deadline: DEADLINE,
    }),
    [SAME_DEADLINE]: true,
  };
  const ask = (maxAttempts: number) =>
    under(
      [
        CLOCK,
        heldTask([held]),
        reads('usage_allocation', [OPERATION], [allocationRow()]),
      ],
      (tx, fin) => openOperation(tx, fin, { ...opening, maxAttempts }),
    );
  const same = await ask(3);
  assert.deepEqual(same.answer, { status: 'existing', operationId: OPERATION });
  const other = await ask(4);
  assert.equal(other.answer.status, 'conflict');
  assert.deepEqual([...same.writes, ...other.writes], []);
});

test('USG-14 an open operation is bound once', async () => {
  const bind = (execution: string | null, writes: boolean) =>
    under(
      [
        reads('usage_operation', [OPERATION], [operationRow({ execution })]),
        ...(writes
          ? [{ statement: 'update "usage_operation"', values: [OPERATION] }]
          : []),
      ],
      (tx, fin) =>
        bindExecution(tx, fin, {
          operationId: OPERATION,
          execution: EXECUTION,
        }),
    );
  const first = await bind(null, true);
  assert.deepEqual(first.answer, { status: 'bound' });
  assert.equal(
    writtenTo(first.writes, 'usage_operation', 'execution'),
    EXECUTION,
  );
  assert.deepEqual((await bind(EXECUTION, false)).answer, { status: 'bound' });
  assert.equal((await bind('other', false)).answer.status, 'conflict');
});

const closing = {
  operationId: OPERATION,
  execution: EXECUTION,
  outcome: 'failed' as const,
};

test('USG-33 closing releases what was never sent and gives back all that was held', async () => {
  const { answer, writes } = await under(
    [
      reads('usage_operation', [OPERATION], [operationRow()]),
      {
        ...reads('usage_attempt', [OPERATION], [attemptRow()]),
        statement: 'update "usage_attempt"',
      },
      reads('usage_allocation', [OPERATION], [allocationRow()]),
      {
        ...reads(
          'usage_operation',
          [OPERATION],
          [operationRow({ closed_at: AT })],
        ),
        statement: 'update "usage_operation"',
      },
      {
        ...reads(
          'usage_allocation',
          [],
          [allocationRow({ reserved_microusd: '0' })],
        ),
        statement: 'update "usage_allocation"',
      },
      ...METERS,
    ],
    (tx, fin) => closeOperation(tx, fin, closing),
  );
  assert.deepEqual(answer, { status: 'closed' });
  assert.equal(writtenTo(writes, 'usage_operation', 'outcome'), 'failed');
  assert.equal(writtenTo(writes, 'usage_allocation', 'reserved_microusd'), '0');
  // The cap of 1,000 less the 100 settled was held; nothing is after the close.
  const held = writes.filter(({ text }) =>
    text.includes('update usage_meter m'),
  );
  assert.ok(held.every(({ values }) => values.map(String).includes('-900')));
});

test('USG-33 a closed operation answers the same outcome again and writes nothing', async () => {
  const { answer, writes } = await under(
    [
      reads(
        'usage_operation',
        [OPERATION],
        [operationRow({ closed_at: AT, outcome: 'failed' })],
      ),
    ],
    (tx, fin) => closeOperation(tx, fin, closing),
  );
  assert.deepEqual(answer, { status: 'closed' });
  assert.deepEqual(writes, []);
});

test('USG-58 a result is deliverable only while nothing of its operation is reserved or authorized', async () => {
  const ask = (states: string[]) =>
    under(
      [
        reads('usage_operation', [OPERATION], [operationRow()]),
        reads(
          'usage_attempt',
          [OPERATION],
          states.map((state) => attemptRow({ state })),
        ),
      ],
      (tx, fin) => deliverability(tx, fin, { operationId: OPERATION }),
    );
  assert.deepEqual((await ask(['settled'])).answer, { status: 'clear' });
  assert.deepEqual((await ask(['settled', 'authorized'])).answer, {
    status: 'blocked',
    reasons: ['attempt_authorized'],
  });
  const absent = await under(
    [reads('usage_operation', [OPERATION], [])],
    (tx, fin) => deliverability(tx, fin, { operationId: OPERATION }),
  );
  assert.deepEqual(absent.answer, { status: 'absent' });
});

test('USG-9 input that is not valid is refused before a row is read', async () => {
  const operationId = 'not-an-id';
  const answers = [
    await under([CLOCK], (tx, fin) =>
      openOperation(tx, fin, { ...opening, allocations: [] }),
    ),
    await under([CLOCK], (tx, fin) =>
      checkHeadroom(tx, fin, { ...headroom, allocations: [] }),
    ),
    await under([], (tx, fin) =>
      bindExecution(tx, fin, { operationId, execution: EXECUTION }),
    ),
    await under([], (tx, fin) =>
      closeOperation(tx, fin, { ...closing, operationId }),
    ),
    await under([], (tx, fin) => deliverability(tx, fin, { operationId })),
  ];
  for (const { answer } of answers) {
    assert.deepEqual(answer, denied('invalid_input'));
  }
});

const TEXT = { source: 'llm', provider: 'openrouter', item: 'model-a' };

const alloc = (route: typeof TEXT, maxMicrousd: bigint) => ({
  ...route,
  maxMicrousd,
});

test('USG-13 USG-70 a payer that cannot spend is refused before any limit', async () => {
  for (const payer of ['payer_missing', 'frozen'] as const) {
    const operations = new OperationService(
      new OperationRepository(),
      new AllocationRepository(new MeterRepository()),
      { readSpendingRefusal: () => Promise.resolve(payer) },
      { checkFit: () => Promise.reject(new Error('a limit was looked at')) },
      { readTime: () => Promise.resolve('2026-12-22T10:00:00.000000Z') },
    );
    const answer = await financeTransaction(
      scriptedDatabase([...LOCK]).db,
      (tx, fin) =>
        operations.checkHeadroom(tx, fin, {
          accountId: LIMIT_ACCOUNT,
          mode: 'scripted',
          allocations: [alloc(TEXT, 1n)],
        }),
    );
    assert.ok(answer.status === 'committed');
    assert.deepEqual(answer.value, denied(payer));
  }
});
