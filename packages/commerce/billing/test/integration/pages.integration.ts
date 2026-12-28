// Calls that meet on one checkout while Stripe is slow: the account never gets a second payment page.
import { sql } from 'drizzle-orm';
import { expect, onTestFinished, test, vi } from 'vitest';
import { CheckoutRepository } from '../../src/checkout/checkout.repository.js';
import {
  ago,
  newUser,
  openWorld,
  sessionId,
} from '../fixtures/billing-world.js';
import { PRICE } from '../fixtures/facts.js';
import { must } from '../fixtures/must.js';

const SESSIONS = '/v1/checkout/sessions';
const MINUTE_MS = 60_000;
const LISTING = '/v1/subscriptions';
const SUBSCRIPTION = '/v1/subscriptions/';

/** A call whose listing of the subscriptions, taken before any payment, is still on its way while another gets a page and pays. */
async function paidMeanwhile() {
  const world = await openWorld();
  const userId = newUser();
  await world.link(userId, `cus_${userId}`);
  const listing = world.fake.hold(LISTING);
  const late = world.startCheckout(userId);
  await listing.read;
  const url = await world.redirect(userId);
  world.fake.completeCheckout(sessionId(url), { priceId: PRICE });
  const session = must(world.fake.sessions.get(sessionId(url)));
  return { world, userId, url, session, late, listing };
}

test('BIL-173 a call whose listing arrives while the paid subscription is still being read starts no second page', async () => {
  const { world, userId, url, session, late, listing } = await paidMeanwhile();
  const reading = world.fake.hold(SUBSCRIPTION);
  const delivered = world.deliver('checkout.session.completed', session);
  await reading.read;
  listing.release();

  const answer = await late;

  reading.release();
  await delivered;
  expect(answer).toStrictEqual({ kind: 'redirect', url });
  expect(world.fake.sessions.size).toBe(1);
  expect(await world.listOperations(userId)).toMatchObject([
    { state: 'succeeded' },
  ]);
});

test('BIL-173 a call whose listing arrives after the payment was recorded starts no second page', async () => {
  const { world, session, late, listing } = await paidMeanwhile();
  await world.deliver('checkout.session.completed', session);
  listing.release();

  const answer = await late;

  expect(answer).toStrictEqual({ kind: 'already_subscribed' });
  expect(world.fake.sessions.size).toBe(1);
});

test('BIL-173 a paid checkout whose subscription cannot be read stays open until its message is processed again', async () => {
  const { world, userId, url, session, late, listing } = await paidMeanwhile();
  world.fake.fail(SUBSCRIPTION, 'server_error');
  const eventId = await world.store('checkout.session.completed', session);
  await world.stripeEvents.processEvent(eventId);
  const unfinished = await world.listOperations(userId);
  listing.release();
  const answer = await late;

  await world.stripeEvents.processEvent(eventId);

  expect(unfinished).toMatchObject([{ state: 'open' }]);
  expect(answer).toStrictEqual({ kind: 'redirect', url });
  expect(world.fake.sessions.size).toBe(1);
  expect(await world.listOperations(userId)).toMatchObject([
    { state: 'succeeded' },
  ]);
});

test.each(['pending', 'open'] as const)(
  'BIL-171 a change that starts from %s leaves a finished operation as it is',
  async (from) => {
    const world = await openWorld();
    const { userId, session } = await world.subscribe();
    await world.deliver('checkout.session.completed', session);
    const finished = await world.listOperations(userId);

    const moved = await new CheckoutRepository().setState(
      world.database.db,
      must(finished[0]).id,
      { from, state: 'expired' },
    );

    expect(finished).toMatchObject([{ state: 'succeeded' }]);
    expect(moved).toBe(false);
    expect(await world.listOperations(userId)).toStrictEqual(finished);
  },
);

test('BIL-171 BIL-172 a page that arrives after its operation was given up is not handed out, and the call gets the newer page', async () => {
  const world = await openWorld();
  const userId = newUser();
  const held = world.fake.hold(SESSIONS);
  const late = world.startCheckout(userId);
  await held.read;
  await world.ageOperations(userId, { createdAt: ago('25 minutes') });
  const url = await world.redirect(userId);
  held.release();

  const answer = await late;

  expect(answer).toStrictEqual({ kind: 'redirect', url });
  expect(await world.listOperations(userId)).toMatchObject([
    { state: 'abandoned', url: null },
    { state: 'open', url },
  ]);
});

test('BIL-171 a call that read the operation before its page was handed out does not give it up', async () => {
  const world = await openWorld();
  const userId = newUser();
  world.fake.fail(SESSIONS, 'drop_after_effect');
  await world.startCheckout(userId);
  onTestFinished(() => void vi.useRealTimers());

  // Holds the operation's row, so that both calls have read it before either writes it.
  const { calls } = await world.database.owner.transaction(async (tx) => {
    await tx.execute(sql`
      SELECT
        id
      FROM
        billing_operation
      WHERE
        user_id = ${userId}
        AND kind = 'checkout'
      FOR UPDATE
    `);
    const sending = world.startCheckout(userId);
    await world.database.waitUntilBlocked(1);
    // The second call finds the operation too old to be sent again.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 25 * MINUTE_MS });
    const givingUp = world.startCheckout(userId);
    await world.database.waitUntilBlocked(2);
    return { calls: Promise.all([sending, givingUp]) };
  });
  const [first, second] = await calls;

  expect(second).toStrictEqual(first);
  expect(await world.listOperations(userId)).toMatchObject([{ state: 'open' }]);
});

test('BIL-171 a failure that arrives after the page was handed out does not give the operation up', async () => {
  const world = await openWorld();
  const userId = newUser();
  world.fake.fail(SESSIONS, 'server_error');
  const held = world.fake.hold(SESSIONS);
  const failing = world.startCheckout(userId);
  await held.read;
  const url = await world.redirect(userId);
  held.release();
  const failed = await failing;

  const next = await world.redirect(userId);

  expect(failed).toStrictEqual({ kind: 'retry_later' });
  expect(next).toBe(url);
  expect(await world.listOperations(userId)).toMatchObject([
    { state: 'open', url },
  ]);
});

test('BIL-57 BIL-173 a paid checkout whose subscription Stripe no longer has succeeds, and the next call lists the subscriptions and starts afresh', async () => {
  const world = await openWorld();
  // A Customer that an earlier payment linked.
  const earlier = newUser();
  await world.link(earlier, `cus_${earlier}`);
  const url0 = await world.redirect(earlier);
  const subscription = world.fake.completeCheckout(sessionId(url0), {
    priceId: PRICE,
  });
  const userId = earlier;
  const session = must(world.fake.sessions.get(sessionId(url0)));
  world.fake.subscriptions.delete(subscription.id);
  await world.deliver('checkout.session.completed', session);
  const before = world.fake.requests.length;

  const url = await world.redirect(userId);

  expect(sessionId(url)).not.toBe(sessionId(url0));
  expect(
    world.fake.requests
      .slice(before)
      .map(({ method, path }) => `${method} ${path}`),
  ).toStrictEqual([`GET ${LISTING}`, `POST ${SESSIONS}`]);
  expect(await world.listOperations(userId)).toMatchObject([
    { state: 'open', url },
    { state: 'succeeded' },
  ]);
});
