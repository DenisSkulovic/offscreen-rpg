// How PostgreSQL finds a checkout operation and a Customer's subscriptions among very many
// (BIL-195). It protects the system invariant that no request is served by an unbounded read
// (docs/system/performance-and-capacity.md). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import type { Db } from '@offscreen/db';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { CheckoutRepository } from '../../src/checkout/checkout.repository.js';
import { EndingRepository } from '../../src/ending/ending.repository.js';
import { ProjectionRepository } from '../../src/subscriptions/projection.repository.js';
import { seedBillingVolume } from '../fixtures/volume.js';

/** Far above what one lookup needs and far below what reading a whole table takes. */
const PAGES = 50;

const checkouts = new CheckoutRepository();
const endings = new EndingRepository();
const projections = new ProjectionRepository();

let fx: TestDatabase;

beforeAll(async () => {
  fx = await createTestDatabase();
  await seedBillingVolume(fx.admin);
});
afterAll(async () => {
  // `before` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

/** The plans of the statements that `run` sends, those of a foreign key among them. */
async function plansOf(run: (db: Db) => Promise<unknown>) {
  const { plans } = await fx.planQueries(run);
  return plans;
}

/** The reads of `table` in the plan of the one statement that matches. */
function readsOf(
  plans: Awaited<ReturnType<typeof plansOf>>,
  statement: RegExp,
  table: string,
) {
  const [plan, ...others] = plans.filter((each) =>
    statement.test(each.statement),
  );
  assert.ok(
    plan && others.length === 0,
    `${String(statement)} did not run once`,
  );
  assert.ok(plan.pages < PAGES, plan.text);
  return {
    reads: plan.reads.filter((read) => read.table === table),
    text: plan.text,
  };
}

test('BIL-195 BIL-7 the checkout in flight is found by its account', async () => {
  const plans = await plansOf((db) => checkouts.findInFlight(db, 'user-77'));

  const { reads, text } = readsOf(
    plans,
    /billing_operation/,
    'billing_operation',
  );
  assert.deepEqual(
    reads.map(({ index }) => index),
    ['billing_operation_in_flight_key'],
    text,
  );
});

test('BIL-195 the operation that made a session is found by the session', async () => {
  const plans = await plansOf((db) =>
    checkouts.findCheckoutBySession(db, 'cs_77'),
  );

  const { reads, text } = readsOf(
    plans,
    /billing_operation/,
    'billing_operation',
  );
  assert.deepEqual(
    reads,
    [
      {
        table: 'billing_operation',
        index: 'billing_operation_stripe_object_id_idx',
        rows: 1,
      },
    ],
    text,
  );
});

test('BIL-195 the unfinished order of an account is found by the account', async () => {
  const plans = await plansOf((db) =>
    checkouts.hasUnfinishedEnding(db, 'user-77'),
  );

  const { reads, text } = readsOf(
    plans,
    /billing_membership_ending/,
    'billing_membership_ending',
  );
  assert.deepEqual(
    reads.map(({ index }) => index),
    ['billing_membership_ending_unfinished_key'],
    text,
  );
});

test.each([
  {
    lookup: 'listed',
    read: async (db: Db) => await endings.listDue(db, 1000),
  },
  {
    lookup: 'counted',
    read: async (db: Db) => await endings.countUnfinished(db),
  },
])(
  'BIL-195 the unfinished orders are $lookup without reading the finished ones',
  async ({ read }) => {
    const plans = await plansOf(read);

    const { reads, text } = readsOf(
      plans,
      /billing_membership_ending/,
      'billing_membership_ending',
    );
    // The heap read of a bitmap scan names no index; a sequential scan would leave none at all.
    assert.deepEqual(
      reads.flatMap(({ index }) => index ?? []),
      ['billing_membership_ending_unfinished_key'],
      text,
    );
  },
);

const byAccount = [
  {
    table: 'billing_operation',
    index: 'billing_operation_user_id_idx',
    rows: 1,
  },
];

test('BIL-195 BIL-3 a link is written after the account has been found to have checked out', async () => {
  const plans = await plansOf((db) =>
    projections.linkCustomer(db, {
      userId: 'user-unlinked',
      customerId: 'cus_linked',
    }),
  );

  const { reads, text } = readsOf(
    plans,
    /insert into\s+billing_customer/i,
    'billing_operation',
  );
  assert.deepEqual(reads, byAccount, text);
});

test('BIL-195 BIL-192 a link moves by the account and by the subscriptions of its Customer', async () => {
  const plans = await plansOf((db) =>
    projections.moveLink(db, {
      userId: 'user-moved',
      customerId: 'cus_after',
    }),
  );

  const move = /update billing_customer as linked/i;
  const account = readsOf(plans, move, 'billing_operation');
  assert.deepEqual(account.reads, byAccount, account.text);
  const held = readsOf(plans, move, 'billing_subscription');
  assert.deepEqual(
    held.reads.map(({ index }) => index),
    ['billing_subscription_stripe_customer_id_idx'],
    held.text,
  );
  // The foreign key looks for subscriptions of the Customer that the link leaves.
  const left = readsOf(
    plans,
    /FROM ONLY "public"\."billing_subscription"/,
    'billing_subscription',
  );
  assert.deepEqual(
    left.reads.map(({ index }) => index),
    ['billing_subscription_stripe_customer_id_idx'],
    left.text,
  );
});
