import { expect, test } from 'vitest';

import { toQueryPlan } from './query-plan.rules.js';

/** A notice as `auto_explain` sends it, with the plan given. */
function explained(plan: object) {
  const answer = { 'Query Text': 'the statement', Plan: plan };
  return `duration: 0.021 ms  plan:\n${JSON.stringify(answer, null, 2)}`;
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

  const plan = toQueryPlan(row);

  expect(plan).toMatchObject({
    statement: 'the statement',
    reads: [
      { table: 'story', index: null, rows: 22 },
      { table: 'member', index: 'member_a_idx+member_b_idx', rows: 3 },
    ],
    sorts: true,
    pages: 9,
  });
  expect(plan?.text).toContain('"Rows Removed by Index Recheck": 2');
});

test('DB-86 a scan is not given the index that a subplan below it uses', () => {
  const row = explained(
    node('Seq Scan', {
      'Relation Name': 'story',
      Plans: [
        node('Index Scan', {
          'Relation Name': 'member',
          'Index Name': 'member_a_idx',
        }),
      ],
    }),
  );
  const bitmap = explained(
    node('Bitmap Heap Scan', {
      'Relation Name': 'story',
      Plans: [
        node('Bitmap Index Scan', { 'Index Name': 'story_a_idx' }),
        node('Index Scan', {
          'Relation Name': 'member',
          'Index Name': 'member_a_idx',
        }),
      ],
    }),
  );

  const plans = [row, bitmap].map((one) => toQueryPlan(one));

  expect(plans.map((plan) => plan?.reads[0])).toStrictEqual([
    { table: 'story', index: null, rows: 1 },
    { table: 'story', index: 'story_a_idx', rows: 1 },
  ]);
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

  const plan = toQueryPlan(row);

  expect(plan?.reads).toStrictEqual([
    { table: 'item', index: 'item_pkey', rows: 1 },
  ]);
  expect(plan?.sorts).toBe(false);
});

test('DB-85 a notice that holds no plan is not taken for one', () => {
  const plan = toQueryPlan('there is already a transaction in progress');

  expect(plan).toBeUndefined();
});
