// A checkout on the real database: its one Customer, its operations and the subscriptions that refuse it.
import { sql } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';
import {
  ago,
  newUser,
  openWorld,
  sessionId,
} from '../fixtures/billing-world.js';
import type { World } from '../fixtures/billing-world.js';
import { PRICE } from '../fixtures/facts.js';
import { must } from '../fixtures/must.js';

const SESSIONS = '/v1/checkout/sessions';

test('BIL-3 BIL-54 BIL-55 a checkout stores the one Customer of the account and the operation as it was sent', async () => {
  const world = await openWorld();
  const userId = newUser();

  const url = await world.redirect(userId);

  const session = must(world.fake.sessions.get(sessionId(url)));
  expect(await world.listMappings()).toStrictEqual([
    { userId, customerId: session.customer },
  ]);
  const [operation, ...others] = await world.listOperations(userId);
  expect(others).toStrictEqual([]);
  expect(operation).toMatchObject({ state: 'open', url });
  const { createdAt, expiresAt, idempotencyKey } = must(operation);
  expect(must(expiresAt).getTime() - createdAt.getTime()).toBe(3_600_000);
  expect(session.expires_at).toBe(must(expiresAt).getTime() / 1000);
  expect(world.fake.requests.at(-1)?.key).toBe(idempotencyKey);
});

test('BIL-43 BIL-141 a Customer of another account that Stripe answers with stays with that account, and no session is made', async () => {
  const world = await openWorld();
  const { fake } = world;
  const holder = await world.subscribe();
  const userId = newUser();
  const customerId = holder.subscription.customer;
  const answered = must(fake.customers.get(customerId));
  fake.customers.clear();
  fake.customers.set(customerId, {
    ...answered,
    metadata: { storyhand_user_id: userId },
  });

  const answer = await world.startCheckout(userId);

  const code = 'customer_of_another_account';
  expect(answer).toStrictEqual({ kind: 'failed', code });
  expect(fake.sessions.size).toBe(1);
  expect(await world.listMappings()).toStrictEqual([
    { userId: holder.userId, customerId },
  ]);
});

test('BIL-47 BIL-182 BIL-183 an account whose link was lost is linked to its Customer again and sold no second membership', async () => {
  const world = await openWorld();
  const { fake } = world;
  const userId = newUser();
  await world.redirect(userId);
  const [linked] = await world.listMappings();
  const customerId = must(linked).customerId;
  fake.subscription({ customer: customerId, priceId: PRICE, status: 'active' });
  await world.forgetAccount(userId);
  const made = fake.count('POST', '/v1/customers');

  const answer = await world.startCheckout(userId);

  expect(answer).toStrictEqual({ kind: 'already_subscribed' });
  expect(await world.listMappings()).toStrictEqual([{ userId, customerId }]);
  expect(fake.count('POST', '/v1/customers')).toBe(made);
  expect(fake.sessions.size).toBe(1);
});

test('BIL-3 BIL-7 two submissions at once share one Customer and one Checkout Session', async () => {
  const world = await openWorld();
  const userId = newUser();
  // Holds both calls where each would start the account's operation.
  const accountLock = sql`
    SELECT
      pg_advisory_xact_lock(hashtextextended (${`billing:${userId}`}, 0))
  `;

  const answers = await world.race(accountLock, () =>
    world.startCheckout(userId),
  );

  const url = await world.redirect(userId);
  expect([{ kind: 'redirect', url }, { kind: 'retry_later' }]).toEqual(
    expect.arrayContaining([...answers]),
  );
  expect(world.fake.customers.size).toBe(1);
  expect(world.fake.sessions.size).toBe(1);
  expect(await world.listOperations(userId)).toHaveLength(1);
});

test('BIL-8 BIL-59 a session whose answer was lost is sent again with the stored key, and made once', async () => {
  const world = await openWorld();
  const { fake } = world;
  const userId = newUser();
  fake.fail(SESSIONS, 'drop_after_effect');
  const lost = await world.startCheckout(userId);
  const [pending] = await world.listOperations(userId);

  const url = await world.redirect(userId);

  expect(lost).toStrictEqual({ kind: 'retry_later' });
  expect(pending?.state).toBe('pending');
  expect([...fake.sessions.keys()]).toStrictEqual([sessionId(url)]);
  const key = pending?.idempotencyKey;
  expect(fake.requests.filter(({ path }) => path === SESSIONS)).toStrictEqual([
    { method: 'POST', path: SESSIONS, key },
    { method: 'POST', path: SESSIONS, key },
  ]);
});

test('BIL-65 BIL-66 a refused session leaves a failed operation, and the next call starts a new one', async () => {
  const world = await openWorld();
  const userId = newUser();
  world.fake.fail(SESSIONS, 'invalid_request');
  await world.startCheckout(userId);
  const [refused, ...others] = await world.listOperations(userId);

  await world.redirect(userId);

  expect(refused).toMatchObject({
    state: 'failed',
    errorCode: 'parameter_invalid_empty',
  });
  expect(others).toStrictEqual([]);
  expect(await world.listOperations(userId)).toStrictEqual([
    refused,
    expect.objectContaining({ state: 'open' }),
  ]);
});

test('BIL-50 after a refused create of a Customer a sweep and a refresh make none, and the next checkout does', async () => {
  const world = await openWorld();
  const userId = newUser();
  // Refused before Stripe saves anything under the key, so the next press may succeed.
  world.fake.fail('/v1/customers', 'invalid_request');
  await world.startCheckout(userId);

  const report = await world.membership.reconcileBilling(() => undefined);
  await world.membership.refreshAccount(userId);
  const sentBefore = world.fake.count('POST', '/v1/customers');
  await world.redirect(userId);

  expect(report).toMatchObject({ due: 0, failures: {} });
  expect(sentBefore).toBe(1);
  expect(await world.listMappings()).toHaveLength(1);
});

test.each([
  { status: 'past_due', kind: 'already_subscribed', asked: 0 },
  { status: 'canceled', kind: 'redirect', asked: 2 },
  { status: 'incomplete_expired', kind: 'redirect', asked: 2 },
])(
  'BIL-6 BIL-56 with a stored subscription that is $status a checkout is answered $kind',
  async ({ status, kind, asked }) => {
    const world = await openWorld();
    const { userId, session } = await world.subscribe(status);
    await world.deliver('checkout.session.completed', session);
    const before = world.fake.requests.length;

    const answer = await world.startCheckout(userId);

    expect(answer.kind).toBe(kind);
    expect(world.fake.requests).toHaveLength(before + asked);
  },
);

/** Makes `before` happen as Stripe is first asked for the session, before it is answered. */
function atSessionRead(world: World, id: string, before: () => void): void {
  const answer = world.fake.answer.bind(world.fake);
  let done = false;
  vi.spyOn(world.fake, 'answer').mockImplementation(async (request) => {
    if (!done && request.url.endsWith(`${SESSIONS}/${id}`)) {
      done = true;
      before();
    }
    return await answer(request);
  });
}

/** An account whose checkout is at its expiry, its subscriptions last listed as it was made. */
async function atExpiry() {
  const world = await openWorld();
  const userId = newUser();
  const id = sessionId(await world.redirect(userId));
  await world.ageOperations(userId, { expiresAt: ago('1 second') });
  await world.ageCustomer(userId, ago('1 hour'));
  const pay = () => world.fake.completeCheckout(id, { priceId: PRICE });
  return { world, userId, id, pay };
}

const MEMBER = { membership: 'member', canSubscribe: false };
const SUBSCRIPTION = '/v1/subscriptions/';
const LISTING = '/v1/subscriptions';

test.each(['before the refresh', 'between its two calls to Stripe'])(
  'BIL-106 BIL-112 a payment made %s shows at the first refresh although its subscription cannot be read',
  async (when) => {
    const { world, userId, id, pay } = await atExpiry();
    const payAndFail = () => {
      pay();
      world.fake.fail(SUBSCRIPTION, 'server_error');
    };
    if (when === 'before the refresh') {
      payAndFail();
    } else {
      atSessionRead(world, id, payAndFail);
    }

    const first = await world.membership.refreshAccount(userId);
    const second = await world.membership.refreshAccount(userId);

    const shown = { ...MEMBER, unconfirmed: false };
    expect([first, second]).toMatchObject([shown, shown]);
  },
);

test('BIL-106 BIL-169 a session that can never be read does not keep a payment from showing', async () => {
  const { world, userId, pay } = await atExpiry();
  pay();
  world.fake.fail(SESSIONS, 'server_error', 100);

  const first = await world.membership.refreshAccount(userId);
  const second = await world.membership.refreshAccount(userId);

  const shown = { ...MEMBER, unconfirmed: false };
  expect([first, second]).toMatchObject([shown, shown]);
  expect(await world.listOperations(userId)).toMatchObject([{ state: 'open' }]);
});

test('BIL-108 BIL-112 when only the listing fails, the view is unconfirmed and the next refresh asks again', async () => {
  const { world, userId, pay } = await atExpiry();
  pay();
  const listing = world.fake.answer.bind(world.fake);
  let failed = false;
  vi.spyOn(world.fake, 'answer').mockImplementation(async (request) => {
    if (!failed && new URL(request.url).pathname === LISTING) {
      failed = true;
      world.fake.fail(LISTING, 'server_error');
    }
    return await listing(request);
  });

  const first = await world.membership.refreshAccount(userId);
  const second = await world.membership.refreshAccount(userId);

  expect(first).toMatchObject({ ...MEMBER, unconfirmed: true });
  expect(second).toMatchObject({ ...MEMBER, unconfirmed: false });
});

test('BIL-108 BIL-112 when the subscription can be neither read nor listed, the next refresh asks again and shows it', async () => {
  const { world, userId, pay } = await atExpiry();
  pay();
  // The read of the subscription, then the listing.
  world.fake.fail(LISTING, 'server_error', 2);

  const first = await world.membership.refreshAccount(userId);
  const second = await world.membership.refreshAccount(userId);

  expect(first).toMatchObject({ membership: 'not_member', unconfirmed: true });
  expect(second).toMatchObject({ ...MEMBER, unconfirmed: false });
});

test('BIL-106 two refreshes at once, one of whose reads of the subscription fails, both show the payment', async () => {
  const { world, userId, pay } = await atExpiry();
  pay();
  world.fake.fail(SUBSCRIPTION, 'server_error');

  const views = await Promise.all([
    world.membership.refreshAccount(userId),
    world.membership.refreshAccount(userId),
  ]);

  const later = await world.membership.refreshAccount(userId);

  expect([...views, later]).toMatchObject([MEMBER, MEMBER, MEMBER]);
});

test('BIL-170 a failure of settling that is not Stripe’s is thrown, and nothing is listed', async () => {
  const { world, userId, id } = await atExpiry();
  world.fake.completeCheckout(id, { priceId: 'price_earlier' });
  world.fake.prices.set(PRICE, null);
  const listed = () =>
    world.fake.requests.filter(({ path }) => path === LISTING).length;
  const before = listed();

  const refreshed = world.membership.refreshAccount(userId);

  await expect(refreshed).rejects.toMatchObject({
    name: 'membership_price_missing',
  });
  expect(listed()).toBe(before);
  await expect(world.membership.refreshAccount(userId)).rejects.toMatchObject({
    name: 'membership_price_missing',
  });
});

test('BIL-60 a paid checkout whose subscription cannot be read is retry_later, and the next call says already subscribed', async () => {
  const { world, userId, pay } = await atExpiry();
  pay();
  world.fake.fail(SUBSCRIPTION, 'server_error');

  const first = await world.startCheckout(userId);
  const second = await world.startCheckout(userId);

  expect(first).toStrictEqual({ kind: 'retry_later' });
  expect(second).toStrictEqual({ kind: 'already_subscribed' });
});

// The Errors table: an error that is not Stripe's is thrown.
test('BIL-60 a failure of settling in a checkout that is not Stripe’s is thrown', async () => {
  const { world, userId, id } = await atExpiry();
  world.fake.completeCheckout(id, { priceId: 'price_earlier' });
  world.fake.prices.set(PRICE, null);

  const started = world.startCheckout(userId);

  await expect(started).rejects.toMatchObject({
    name: 'membership_price_missing',
  });
});
