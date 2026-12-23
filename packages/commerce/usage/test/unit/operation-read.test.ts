import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  storedRow as row,
  storedRows,
} from '@offscreen/db/testing';
import {
  usageAllocation,
  usageAttempt,
  usageOperation,
} from '../../src/db/tables/index.js';
import { readOperation } from '../fixtures/administration.js';

const OPERATION = '00000000-0000-4000-8000-000000000001';
const STATED = '00000000-0000-4000-8000-000000000002';
const RATED = '00000000-0000-4000-8000-000000000003';
const OPEN = '00000000-0000-4000-8000-000000000004';
const ROUTE = { source: 'live', provider: 'openrouter', item: 'writer' };

const attempt = (id: string, values: Record<string, unknown>) =>
  row(usageAttempt, {
    id,
    operation_id: OPERATION,
    attempt_key: id,
    ...ROUTE,
    amount_microusd: 100,
    ...values,
  });

test("an operation tells each cost's basis, who booked it and what is still held (USG-35)", async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "usage_operation" where "usage_operation"."task_key"',
      values: ['task/1'],
      answer: [
        row(usageOperation, {
          id: OPERATION,
          task_key: 'task/1',
          mode: 'live',
          cap_microusd: 300,
        }),
      ],
    },
    {
      statement: 'from "usage_attempt" where "usage_attempt"."operation_id"',
      values: [OPERATION],
      answer: storedRows([
        attempt(STATED, {
          state: 'settled',
          cost_microusd: 40,
          cost_basis: 'reported',
        }),
        attempt(RATED, {
          state: 'settled',
          cost_microusd: 30,
          cost_basis: 'estimated',
        }),
        attempt(OPEN, { state: 'reserved' }),
      ]),
      times: 1,
    },
    {
      statement: 'from "usage_settlement" inner join "usage_attempt"',
      values: [OPERATION, 1],
      answer: [
        { attemptId: STATED, reporter: 'runtime' },
        { attemptId: RATED, reporter: 'runtime' },
      ],
    },
    {
      statement: 'sum("cost_usd")::text',
      values: [OPERATION],
      answer: [{ total: '0.000070' }],
    },
    {
      statement: 'from "usage_allocation"',
      values: [OPERATION],
      answer: [
        row(usageAllocation, {
          operation_id: OPERATION,
          ...ROUTE,
          cap_microusd: 300,
          settled_microusd: 70,
          reserved_microusd: 100,
        }),
      ],
    },
  ]);
  const read = await readOperation(db, { taskKey: 'task/1' });
  assert.deepEqual(
    read?.attempts.map((a) => [a.attemptId, a.costBasis, a.settledBy]),
    [
      [STATED, 'reported', 'runtime'],
      [RATED, 'estimated', 'runtime'],
      [OPEN, null, null],
    ],
  );
  assert.equal(read.settledUsd, '0.00007');
  assert.deepEqual(
    [read.settledMicrousd, read.reservedMicrousd, read.unreservedMicrousd],
    [70n, 100n, 130n],
  );
});

test('an unknown operation is absent (USG-35)', async () => {
  const { db } = scriptedDatabase([
    { statement: 'from "usage_operation"', values: [OPERATION] },
  ]);
  assert.equal(await readOperation(db, { operationId: OPERATION }), undefined);
});

test('an operation without a settled cost has spent nothing (USG-35)', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "usage_operation"',
      values: [OPERATION],
      answer: [row(usageOperation, { id: OPERATION, mode: 'live' })],
    },
    { statement: 'sum("cost_usd")::text', answer: [{ total: null }] },
    { statement: 'from "usage_settlement" inner join', values: [OPERATION] },
    { statement: 'from "usage_attempt"', values: [OPERATION] },
    { statement: 'from "usage_allocation"', values: [OPERATION] },
  ]);
  const read = await readOperation(db, { operationId: OPERATION });
  assert.deepEqual([read?.settledUsd, read?.attempts], ['0', []]);
});
