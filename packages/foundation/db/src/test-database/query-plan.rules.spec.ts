import { expect, test } from 'vitest';

import { isTransactionControl, toQueryPlan } from './query-plan.rules.js';

/** One row of `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`, with the plan given. */
function explained(plan: object) {
  return { 'QUERY PLAN': [{ Plan: plan }] };
}

function node(type: string, fields: object = {}) {
  return {
    'Node Type': type,
    'Actual Rows': 1,
    'Actual Loops': 1,
    ...fields,
  };
}

test('DB-86 the rows read of a table are those returned and those dropped, over every loop', () => {
  const row = explained(
    node('Nested Loop', {
      'Shared Hit Blocks': 7,
      'Shared Read Blocks': 2,
      Plans: [
        node('Seq Scan', {
          'Relation Name': 'story',
          'Actual Rows': 2.5,
          'Actual Loops': 4,
          'Rows Removed by Filter': 3,
        }),
        node('Sort', {
          Plans: [
            node('Bitmap Heap Scan', {
              'Relation Name': 'member',
              'Rows Removed by Index Recheck': 2,
              Plans: [
                node('BitmapOr', {
                  Plans: [
                    node('Bitmap Index Scan', { 'Index Name': 'member_a_idx' }),
                    node('Bitmap Index Scan', { 'Index Name': 'member_b_idx' }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  );

  const plan = toQueryPlan('the statement', row);

  expect(plan).toMatchObject({
    statement: 'the statement',
    reads: [
      { table: 'story', index: null, rows: 22 },
      { table: 'member', index: 'member_a_idx+member_b_idx', rows: 3 },
    ],
    sorts: true,
    pages: 9,
  });
  expect(plan.text).toContain('"Rows Removed by Index Recheck": 2');
});

test('DB-86 the table that a change writes to is not counted as read', () => {
  const row = explained(
    node('ModifyTable', {
      'Relation Name': 'item',
      Plans: [
        node('Index Scan', {
          'Relation Name': 'item',
          'Index Name': 'item_pkey',
        }),
      ],
    }),
  );

  const plan = toQueryPlan('the statement', row);

  expect(plan.reads).toStrictEqual([
    { table: 'item', index: 'item_pkey', rows: 1 },
  ]);
  expect(plan.sorts).toBe(false);
});

test.each([
  'begin',
  'commit',
  'rollback',
  'savepoint sp1',
  'release savepoint sp1',
  'set local transaction_timeout = 0',
])('DB-85 %s is transaction control, which has no plan', (statement) => {
  expect(isTransactionControl(statement)).toBe(true);
});

test.each(['SELECT 1', '  update item SET weight = 1'])(
  'DB-85 %s is not transaction control',
  (statement) => {
    expect(isTransactionControl(statement)).toBe(false);
  },
);
