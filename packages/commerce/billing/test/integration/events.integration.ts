// Stripe's events on the real database: stored once, claimed once, and projected in order.
import { sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { ago, openWorld } from '../fixtures/billing-world.js';
import { PRICE, SECRET } from '../fixtures/facts.js';

test('BIL-20 BIL-22 BIL-91 a completed Checkout Session succeeds its operation and makes the account a member', async () => {
  const world = await openWorld();
  const { userId, session } = await world.subscribe();

  const processed = await world.deliver('checkout.session.completed', session);

  expect(processed).toStrictEqual({ kind: 'processed', outcome: 'synced' });
  expect(await world.listOperations(userId)).toMatchObject([
    { state: 'succeeded' },
  ]);
  const { membership } = await world.membership.readBilling(userId);
  expect(membership).toBe('member');
});

test("BIL-22 BIL-93 a membership bought at an earlier Price of the offer's product still counts", async () => {
  const world = await openWorld();
  world.fake.prices.set('price_earlier', world.fake.productOf(PRICE));
  const { userId, subscription } = await world.subscribe();
  Object.assign(subscription.items.data[0]?.price ?? {}, {
    id: 'price_earlier',
  });

  await world.deliver('customer.subscription.updated', subscription);

  const { membership } = await world.membership.readBilling(userId);
  expect(membership).toBe('member');
});

test('BIL-158 an event is not gone because Stripe lacks the Price of the offer', async () => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  Object.assign(subscription.items.data[0]?.price ?? {}, {
    id: 'price_earlier',
  });
  world.fake.prices.set(PRICE, null);
  const id = await world.store('customer.subscription.updated', subscription);

  const processed = await world.stripeEvents.processEvent(id);

  expect(processed).toStrictEqual({
    kind: 'failed',
    code: 'membership_price_missing',
  });
  expect(await world.readEvent(id)).toMatchObject({ processedAt: null });
});

test('BIL-13 BIL-80 two deliveries of one event at once store it once, and both are accepted', async () => {
  const world = await openWorld();
  const { id, body, signature } = world.fake.event(
    'invoice.paid',
    { id: 'in_1' },
    SECRET,
  );
  // Lets both look for the event, and neither write it.
  const readOnly = sql`LOCK TABLE billing_event IN SHARE MODE`;

  const received = await world.race(readOnly, () =>
    world.stripeEvents.receiveEvent(body, signature),
  );

  expect(received).toHaveLength(2);
  expect(received).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'accepted', duplicate: false }),
      expect.objectContaining({ kind: 'accepted', duplicate: true }),
    ]),
  );
  expect(await world.readEvent(id)).toMatchObject({ attempts: 0 });
});

test('BIL-14 BIL-83 two processors that reach an event at once claim it once', async () => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  const id = await world.store('customer.subscription.created', subscription);
  const before = world.fake.requests.length;
  // Holds both at the claim of the event.
  const eventLock = sql`
    SELECT
      stripe_event_id
    FROM
      billing_event
    WHERE
      stripe_event_id = ${id}
    FOR UPDATE
  `;

  const processed = await world.race(eventLock, () =>
    world.stripeEvents.processEvent(id),
  );

  expect(processed.map(({ kind }) => kind).sort()).toStrictEqual([
    'processed',
    'skipped',
  ]);
  expect(world.fake.requests).toHaveLength(before + 1);
  expect(await world.readEvent(id)).toMatchObject({ attempts: 1 });
});

test('BIL-14 BIL-85 a claim holds for a minute, and the next one counts after a process that died', async () => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  const id = await world.store('customer.subscription.created', subscription);
  await world.ageEvent(id, { attempts: 1, claimedAt: ago('50 seconds') });
  const held = await world.stripeEvents.processEvent(id);
  await world.ageEvent(id, { claimedAt: ago('61 seconds') });

  const taken = await world.stripeEvents.processEvent(id);

  expect(held).toStrictEqual({ kind: 'skipped' });
  expect(taken).toStrictEqual({ kind: 'processed', outcome: 'synced' });
  expect(await world.readEvent(id)).toMatchObject({ attempts: 2 });
});

test('BIL-18 a sync that started earlier never overwrites a later one, though it answers last', async () => {
  const world = await openWorld();
  const { fake, membership, stripeEvents } = world;
  const { userId, subscription, invoice } = await world.subscribe();
  // The first sync reads `active` and `paid`, and gets its answer only after the second one.
  const early = await world.store(
    'customer.subscription.updated',
    subscription,
  );
  const held = fake.hold(`/v1/subscriptions/${subscription.id}`);
  const late = stripeEvents.processEvent(early);
  await held.read;
  subscription.status = 'past_due';
  invoice.status = 'open';
  await world.deliver('customer.subscription.updated', subscription);

  held.release();

  expect(await late).toStrictEqual({ kind: 'processed', outcome: 'synced' });
  expect(await membership.readBilling(userId)).toMatchObject({
    subscription: { status: 'past_due' },
    latestInvoice: { status: 'open' },
  });
});

test('BIL-16 BIL-19 BIL-99 BIL-140 BIL-143 BIL-144 a paid invoice shows its subscription and its amounts to the account', async () => {
  const world = await openWorld();
  const { userId, invoice } = await world.subscribe();

  await world.deliver('invoice.paid', invoice);

  expect(await world.membership.readBilling(userId)).toMatchObject({
    mode: 'test',
    membership: 'member',
    subscription: {
      status: 'active',
      offer: 'membership-monthly',
      currentPeriodEnd: '2030-03-17T17:46:40.000Z',
    },
    latestInvoice: {
      status: 'paid',
      amountDue: 900,
      amountPaid: 900,
      currency: 'eur',
    },
  });
});
