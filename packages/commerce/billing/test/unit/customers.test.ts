import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ensureCustomer, resumeCustomer } from '../../src/customers.js';
import { findInFlight, SAVED_SERVER_ERROR } from '../../src/operations.js';
import type { BillingDeps } from '../../src/index.js';
import { FakeStripe, ownerOf } from '../fixtures/fake-stripe.js';
import {
  billing,
  inFlight,
  keepsPending,
  lock,
  mapping,
  moves,
  OPERATION_KEY,
  operationRow,
  stored,
  USER,
} from '../fixtures/facts.js';

const inFlightOf = (deps: BillingDeps) =>
  findInFlight(deps.db, USER, 'customer');
const mapped = {
  statement: /^insert into "billing_customer".*on conflict do nothing/,
};
/** What is read before the Customer operation `row` is resumed. */
const resuming = (row: ReturnType<typeof operationRow>) => [
  mapping(null),
  lock,
  inFlight(row),
];

test('BIL-3 a mapped account keeps its Customer without asking Stripe', async () => {
  const { deps, fake } = billing([mapping('cus_9')]);
  assert.deepEqual(await ensureCustomer(deps, USER), {
    status: 'customer',
    customerId: 'cus_9',
  });
  assert.deepEqual(fake.requests, []);
});

test('BIL-3 BIL-4 a new account gets one Customer that carries only our user id, created with the committed key', async () => {
  const { deps, fake } = billing([
    { ...mapping(null), times: 2 },
    lock,
    inFlight(),
    stored(operationRow('customer')),
    { ...mapped, values: [USER, 'cus_1'] },
    moves('succeeded', 'cus_1'),
    mapping('cus_1'),
  ]);
  assert.deepEqual(await ensureCustomer(deps, USER), {
    status: 'customer',
    customerId: 'cus_1',
  });
  assert.deepEqual(fake.requests, [
    { method: 'POST', path: '/v1/customers', key: OPERATION_KEY },
  ]);
  assert.deepEqual([...fake.customers.values()].map(ownerOf), [USER]);
});

test('BIL-3 a Customer mapped by someone else under the lock is used', async () => {
  const { deps, fake } = billing([
    mapping(null),
    lock,
    inFlight(),
    { ...mapping('cus_2'), times: 2 },
  ]);
  assert.deepEqual(await ensureCustomer(deps, USER), {
    status: 'customer',
    customerId: 'cus_2',
  });
  assert.deepEqual(fake.requests, []);
});

test('BIL-4 a lost response stays pending and is replayed with its key', async () => {
  const fake = new FakeStripe();
  fake.fail('/v1/customers', 'drop_after_effect');
  const row = operationRow('customer', { age: 60 });
  const lost = billing([...resuming(row), keepsPending(null)], fake);
  assert.deepEqual(await ensureCustomer(lost.deps, USER), {
    status: 'retry_later',
  });
  const replayed = billing(
    [...resuming(row), mapped, moves('succeeded', 'cus_1'), mapping('cus_1')],
    fake,
  );
  assert.equal((await ensureCustomer(replayed.deps, USER)).status, 'customer');
  assert.equal(fake.customers.size, 1);
});

test('BIL-4 a server error saved under the key is remembered, so the create is never replayed', async () => {
  const fake = new FakeStripe();
  fake.fail('/v1/customers', 'server_error');
  const { deps } = billing(
    [...resuming(operationRow('customer')), keepsPending(SAVED_SERVER_ERROR)],
    fake,
  );
  assert.deepEqual(await ensureCustomer(deps, USER), {
    status: 'retry_later',
  });
});

for (const [name, values] of [
  ['past the key retention', { age: 24 * 60 }],
  ['after a saved server error', { errorCode: SAVED_SERVER_ERROR }],
] as const) {
  test(`BIL-4 ${name} the Customer is found by search, not created again`, async () => {
    const fake = new FakeStripe();
    await fake
      .client()
      .customers.create({ metadata: { storyhand_user_id: USER } });
    const { deps } = billing(
      [
        ...resuming(operationRow('customer', values)),
        mapped,
        moves('succeeded', 'cus_1'),
        mapping('cus_1'),
      ],
      fake,
    );
    assert.deepEqual(await ensureCustomer(deps, USER), {
      status: 'customer',
      customerId: 'cus_1',
    });
    assert.equal(fake.count('POST', '/v1/customers'), 1);
  });
}

test('BIL-4 nothing found is trusted only 5 minutes after the last attempt, then the operation is abandoned', async () => {
  const saved = { errorCode: SAVED_SERVER_ERROR };
  const waiting = billing([inFlight(operationRow('customer', saved))]);
  const [recent] = await inFlightOf(waiting.deps);
  assert.ok(recent);
  assert.deepEqual(await resumeCustomer(waiting.deps, recent), {
    status: 'retry_later',
  });
  const late = billing([
    inFlight(operationRow('customer', { ...saved, age: 6 })),
    moves('abandoned'),
  ]);
  const [old] = await inFlightOf(late.deps);
  assert.ok(old);
  assert.deepEqual(await resumeCustomer(late.deps, old), {
    status: 'abandoned',
  });
});

test('BIL-4 an abandoned operation makes way for a new one only for a caller that needs a Customer', async () => {
  const { deps, fake } = billing([
    ...resuming(
      operationRow('customer', { age: 6, errorCode: SAVED_SERVER_ERROR }),
    ),
    moves('abandoned'),
    { ...mapping(null), times: 2 },
    lock,
    inFlight(),
    stored(operationRow('customer')),
    mapped,
    moves('succeeded', 'cus_1'),
    mapping('cus_1'),
  ]);
  assert.equal((await ensureCustomer(deps, USER)).status, 'customer');
  assert.equal(fake.count('POST', '/v1/customers'), 1);
});
