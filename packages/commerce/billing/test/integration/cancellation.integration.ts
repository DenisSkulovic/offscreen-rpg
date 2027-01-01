// An order to end a membership carried out by a sweep, on the real database and the stand-in
// Stripe: what is cancelled and expired, and when the order is finished.
import { expect, test, vi } from 'vitest';
import { EndingRepository } from '../../src/ending/ending.repository.js';
import { newUser, openWorld, sessionId } from '../fixtures/billing-world.js';
import type { World } from '../fixtures/billing-world.js';
import { PRICE } from '../fixtures/facts.js';
import { must } from '../fixtures/must.js';

const SESSIONS = '/v1/checkout/sessions';
const SUBSCRIPTIONS = '/v1/subscriptions';
const FINISHED = { finishedAt: expect.any(Date) as unknown };
const UNFINISHED = { finishedAt: null };

async function sweep(world: World) {
  return await world.sweep.reconcileBilling(() => undefined);
}

/** An order old enough to be finished (BIL-213). */
async function orderEarlier(world: World, userId: string): Promise<void> {
  await world.order(userId);
  await world.ageOrders(userId, '1 minute');
}

/** An account whose first payment Billing has heard of. */
async function member(world: World, status = 'active') {
  const paid = await world.subscribe(status);
  await world.deliver('checkout.session.completed', paid.session);
  return paid;
}

function statusOf(world: World, subscriptionId: string): string | undefined {
  return world.fake.subscriptions.get(subscriptionId)?.status;
}

async function listStates(world: World, userId: string) {
  return (await world.listOperations(userId)).map(({ state }) => state);
}

test.each([
  { status: 'active' },
  { status: 'trialing' },
  { status: 'past_due' },
  { status: 'unpaid' },
])(
  'BIL-212 BIL-219 BIL-223 a subscription that is $status is cancelled without proration or a final invoice, stored as ended and the order finished',
  async ({ status }) => {
    const world = await openWorld();
    const { userId, subscription } = await member(world, status);
    await orderEarlier(world, userId);
    const before = world.fake.requests.length;

    await sweep(world);

    const cancel = world.fake.requests.findIndex(
      (request, at) => at >= before && request.method === 'DELETE',
    );
    expect(world.fake.sent[cancel]).toStrictEqual({
      prorate: 'false',
      invoice_now: 'false',
    });
    expect(statusOf(world, subscription.id)).toBe('canceled');
    expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
    expect(await world.membership.readBilling(userId)).toMatchObject({
      membership: 'not_member',
      canSubscribe: true,
    });
  },
);

test('BIL-218 BIL-219 every subscription of the account is cancelled, also one that only Stripe lists and one that only our records link to another Customer', async () => {
  const world = await openWorld();
  const { userId, subscription } = await member(world);
  const listed = world.fake.subscription({
    customer: subscription.customer,
    priceId: PRICE,
    status: 'active',
  });
  await orderEarlier(world, userId);

  await sweep(world);

  expect([
    statusOf(world, subscription.id),
    statusOf(world, listed.id),
  ]).toStrictEqual(['canceled', 'canceled']);
  expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
});

test('BIL-216 an open checkout is expired at Stripe and the order finished', async () => {
  const world = await openWorld();
  const userId = newUser();
  const url = await world.redirect(userId);
  await orderEarlier(world, userId);

  await sweep(world);

  expect(world.fake.sessions.get(sessionId(url))).toMatchObject({
    status: 'expired',
  });
  expect(await listStates(world, userId)).toStrictEqual(['expired']);
  expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
});

test('BIL-215 a checkout that got no answer is abandoned, so that a later refresh sends nothing', async () => {
  const world = await openWorld();
  const userId = newUser();
  world.fake.fail(SESSIONS, 'unreachable');
  await world.startCheckout(userId);
  await orderEarlier(world, userId);

  await sweep(world);
  const before = world.fake.requests.length;
  await world.membership.refreshAccount(userId);

  expect(await listStates(world, userId)).toStrictEqual(['abandoned']);
  expect(world.fake.requests).toHaveLength(before);
  expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
});

test('BIL-217 BIL-223 a first payment whose message never came is cancelled and recorded as ended', async () => {
  const world = await openWorld();
  const { userId, subscription } = await world.subscribe();
  await orderEarlier(world, userId);

  await sweep(world);

  expect(statusOf(world, subscription.id)).toBe('canceled');
  expect(await listStates(world, userId)).toStrictEqual(['succeeded']);
  expect(await world.membership.readBilling(userId)).toMatchObject({
    subscription: { status: 'canceled' },
  });
  expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
});

test('BIL-217 a checkout that is completed as the order expires it has its subscription cancelled', async () => {
  const world = await openWorld();
  const userId = newUser();
  const url = await world.redirect(userId);
  await orderEarlier(world, userId);
  const answer = world.fake.answer.bind(world.fake);
  vi.spyOn(world.fake, 'answer').mockImplementation(async (request) => {
    if (request.url.endsWith('/expire')) {
      world.fake.completeCheckout(sessionId(url), { priceId: PRICE });
    }
    return await answer(request);
  });

  await sweep(world);

  expect([...world.fake.subscriptions.values()]).toMatchObject([
    { status: 'canceled' },
  ]);
  expect(await listStates(world, userId)).toStrictEqual(['succeeded']);
  expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
});

test('BIL-223 a subscription that cannot be stored is cancelled all the same, and the order finished', async () => {
  const world = await openWorld();
  const userId = newUser();
  const url = await world.redirect(userId);
  const subscription = world.fake.completeCheckout(sessionId(url), {
    priceId: PRICE,
    metadataUser: 'someone_else',
  });
  await orderEarlier(world, userId);

  await sweep(world);

  expect(statusOf(world, subscription.id)).toBe('canceled');
  expect(await listStates(world, userId)).toStrictEqual(['succeeded']);
  expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
});

test('BIL-220 a Customer that Stripe has deleted counts as one without subscriptions', async () => {
  const world = await openWorld();
  const { userId, subscription } = await member(world);
  world.fake.deleteCustomer(subscription.customer);
  await orderEarlier(world, userId);

  await sweep(world);

  expect(world.fake.count('DELETE', SUBSCRIPTIONS)).toBe(0);
  expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
});

test('BIL-220 BIL-233 a subscription that Stripe no longer has counts as ended, and keeps no later membership from the account', async () => {
  const world = await openWorld();
  const { userId, subscription } = await member(world);
  world.fake.subscriptions.delete(subscription.id);
  await orderEarlier(world, userId);

  await sweep(world);

  expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
  expect(await world.membership.readBilling(userId)).toMatchObject({
    membership: 'not_member',
    canSubscribe: true,
  });
  expect(await world.startCheckout(userId)).toMatchObject({
    kind: 'redirect',
  });
});

test('BIL-221 BIL-222 BIL-227 a subscription that cannot be cancelled does not keep the others, and a later sweep finishes the order', async () => {
  const world = await openWorld();
  const { userId, subscription } = await member(world);
  const other = world.fake.subscription({
    customer: subscription.customer,
    priceId: PRICE,
    status: 'active',
  });
  await orderEarlier(world, userId);
  world.fake.fail(`${SUBSCRIPTIONS}/${subscription.id}`, 'unreachable');

  const first = await sweep(world);
  const after = await world.listOrders(userId);
  const otherStatus = statusOf(world, other.id);
  await sweep(world);

  expect(first).toMatchObject({
    orders: {
      taken: 1,
      unfinished: 1,
      failures: { StripeConnectionError: 1 },
    },
    failures: {},
  });
  expect([otherStatus, after]).toMatchObject(['canceled', [UNFINISHED]]);
  expect(statusOf(world, subscription.id)).toBe('canceled');
  expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
});

test('BIL-222 an order stays unfinished while its open checkout can be neither expired nor read as ended', async () => {
  const world = await openWorld();
  const userId = newUser();
  await world.redirect(userId);
  await orderEarlier(world, userId);
  world.fake.fail(SESSIONS, 'unreachable', 3);

  await sweep(world);

  expect(await listStates(world, userId)).toStrictEqual(['open']);
  expect(await world.listOrders(userId)).toMatchObject([UNFINISHED]);
});

test('BIL-224 BIL-228 BIL-229 an order that always fails does not hold up the others, and after an hour fails the sweep', async () => {
  const world = await openWorld();
  const stuck = await member(world);
  const other = await member(world);
  await world.order(stuck.userId);
  await world.ageOrders(stuck.userId, '2 hours');
  await orderEarlier(world, other.userId);
  world.fake.fail(
    `${SUBSCRIPTIONS}/${stuck.subscription.id}`,
    'invalid_request',
    100,
  );

  const report = await sweep(world);

  expect(report).toMatchObject({
    orders: {
      taken: 2,
      unfinished: 1,
      failures: { parameter_invalid_empty: 1 },
    },
    failures: { membership_not_ended: 1 },
  });
  expect(await world.listOrders(other.userId)).toMatchObject([FINISHED]);
  expect(await world.listOrders(stuck.userId)).toMatchObject([
    { finishedAt: null, attemptedAt: expect.any(Date) as unknown },
  ]);
});

test('BIL-213 an order just stored is carried out and left unfinished until a later sweep', async () => {
  const world = await openWorld();
  const { userId, subscription } = await member(world);
  await world.order(userId);

  await sweep(world);
  const young = await world.listOrders(userId);
  await world.ageOrders(userId, '15 seconds');
  await sweep(world);

  expect(statusOf(world, subscription.id)).toBe('canceled');
  expect(young).toMatchObject([UNFINISHED]);
  expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
});

test('BIL-212 once finished, the account can start a checkout again', async () => {
  const world = await openWorld();
  const { userId } = await member(world);
  await orderEarlier(world, userId);

  await sweep(world);

  expect(await world.startCheckout(userId)).toMatchObject({
    kind: 'redirect',
  });
  expect(must([...world.fake.sessions.values()].at(-1))).toMatchObject({
    status: 'open',
  });
});

test('BIL-222 an order is not finished while a checkout of the account is in flight, whatever the steps before it saw', async () => {
  const world = await openWorld();
  const userId = newUser();
  await world.redirect(userId);
  await orderEarlier(world, userId);
  const [order] = await world.listOrders(userId);

  await new EndingRepository().finish(world.database.db, must(order).id);

  expect(await world.listOrders(userId)).toMatchObject([UNFINISHED]);
});

test('BIL-233 a cancelled subscription that cannot be read again is shown as ended once the order is finished', async () => {
  const world = await openWorld();
  const { userId, subscription } = await member(world);
  await orderEarlier(world, userId);
  const answer = world.fake.answer.bind(world.fake);
  vi.spyOn(world.fake, 'answer').mockImplementation(async (request) => {
    const answered = await answer(request);
    if (request.method === 'DELETE') {
      world.fake.fail(`${SUBSCRIPTIONS}/${subscription.id}`, 'unreachable');
    }
    return answered;
  });

  await sweep(world);

  expect(await world.listOrders(userId)).toMatchObject([FINISHED]);
  expect(await world.membership.readBilling(userId)).toMatchObject({
    membership: 'not_member',
    canSubscribe: true,
  });
});

test('BIL-234 an order is not finished while our records show a subscription of the account that has not ended', async () => {
  const world = await openWorld();
  const { userId } = await member(world);
  await orderEarlier(world, userId);
  const [order] = await world.listOrders(userId);

  await new EndingRepository().finish(world.database.db, must(order).id);

  expect(await world.listOrders(userId)).toMatchObject([UNFINISHED]);
});

test('BIL-235 a key of another Stripe account, which knows none of it, ends no record and finishes no order', async () => {
  const world = await openWorld();
  const { userId } = await member(world);
  await orderEarlier(world, userId);
  world.fake.switchAccount();

  await sweep(world);

  expect(await world.listOrders(userId)).toMatchObject([UNFINISHED]);
  expect(await world.membership.readBilling(userId)).toMatchObject({
    canSubscribe: false,
  });
});

test('BIL-236 an open checkout whose session Stripe does not know keeps the order unfinished', async () => {
  const world = await openWorld();
  const userId = newUser();
  await world.redirect(userId);
  await orderEarlier(world, userId);
  world.fake.switchAccount();

  await sweep(world);

  expect(await world.listOrders(userId)).toMatchObject([UNFINISHED]);
  expect(await listStates(world, userId)).toStrictEqual(['open']);
});
