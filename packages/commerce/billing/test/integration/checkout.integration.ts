// A checkout on the real database: its operations, the Customer a payment links and the subscriptions that refuse it.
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

test('BIL-54 BIL-55 BIL-152 a first checkout names no Customer, links none, and stores the operation as it was sent', async () => {
  const world = await openWorld();
  const userId = newUser();

  const url = await world.redirect(userId);

  const session = must(world.fake.sessions.get(sessionId(url)));
  expect(session.customer).toBeNull();
  expect(await world.listMappings()).toStrictEqual([]);
  const [operation, ...others] = await world.listOperations(userId);
  expect(others).toStrictEqual([]);
  expect(operation).toMatchObject({ state: 'open', url });
  const { createdAt, expiresAt, idempotencyKey } = must(operation);
  expect(must(expiresAt).getTime() - createdAt.getTime()).toBe(3_600_000);
  expect(session.expires_at).toBe(must(expiresAt).getTime() / 1000);
  expect(world.fake.requests.at(-1)?.key).toBe(idempotencyKey);
});

test('BIL-7 two submissions at once share one Checkout Session', async () => {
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
  await world.link(userId, `cus_${userId}`);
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

/** An account that paid on its page; Stripe made the Customer, and no message has arrived. */
async function pay(world: World) {
  const userId = newUser();
  const url = await world.redirect(userId);
  const subscription = world.fake.completeCheckout(sessionId(url), {
    priceId: PRICE,
  });
  const link = { userId, customerId: subscription.customer };
  return { userId, subscription, link, url };
}

test.each([
  { first: 'customer.subscription.created', of: 'subscription' as const },
  { first: 'invoice.paid', of: 'invoice' as const },
  { first: 'checkout.session.completed', of: 'session' as const },
])(
  'BIL-186 BIL-189 when $first arrives first, the Customer is linked and the membership projected',
  async ({ first, of }) => {
    const world = await openWorld();
    const { userId, subscription, link, url } = await pay(world);
    const ids = {
      subscription: subscription.id,
      invoice: must(subscription.latest_invoice),
      session: sessionId(url),
    };

    await world.deliver(first, { id: ids[of] });

    expect(await world.listMappings()).toStrictEqual([link]);
    expect(await world.membership.readBilling(userId)).toMatchObject({
      membership: 'member',
      latestInvoice: { status: 'paid' },
    });
    expect(await world.startCheckout(userId)).toStrictEqual({
      kind: 'already_subscribed',
    });
    expect(world.fake.sessions.size).toBe(1);
  },
);

test('BIL-186 BIL-190 BIL-191 a return from the payment page asks for the session, not more than every 10 seconds', async () => {
  const world = await openWorld();
  const { userId, link } = await pay(world);

  const early = await world.membership.refreshAccount(userId);
  const askedEarly = world.fake.count('GET', SESSIONS);
  await world.ageOperations(userId, { updatedAt: ago('1 minute') });
  const view = await world.membership.refreshAccount(userId);

  expect(early).toMatchObject({ membership: 'not_member', unconfirmed: true });
  expect(askedEarly).toBe(0);
  expect(view).toMatchObject({ membership: 'member', unconfirmed: false });
  expect(await world.listMappings()).toStrictEqual([link]);
});

test.each([
  { claim: 'no account', metadata: {} },
  { claim: 'an account without a checkout', metadata: undefined },
  { claim: 'a live-mode object', livemode: true },
])(
  'BIL-17 BIL-186 BIL-187 a subscription of $claim links no Customer',
  async ({ claim, metadata, livemode }) => {
    const world = await openWorld();
    const userId = newUser();
    if (claim === 'a live-mode object') {
      await world.redirect(userId);
    }
    const subscription = world.fake.subscription({
      customer: 'cus_new',
      priceId: PRICE,
      status: 'active',
      metadata: metadata ?? { storyhand_user_id: userId },
      livemode: livemode ?? false,
    });

    await world.deliver('customer.subscription.created', {
      id: subscription.id,
    });

    expect(await world.listMappings()).toStrictEqual([]);
  },
);

/** A paid checkout of an account that was linked to `cus_first` meanwhile. */
async function paidElsewhere(status?: string) {
  const world = await openWorld();
  const paid = await pay(world);
  await world.link(paid.userId, 'cus_first');
  if (status !== undefined) {
    world.fake.subscription({
      customer: 'cus_first',
      priceId: PRICE,
      status,
      metadata: { storyhand_user_id: paid.userId },
    });
  }
  const session = must(world.fake.sessions.get(sessionId(paid.url)));
  const linked = [{ userId: paid.userId, customerId: 'cus_first' }];
  return { world, ...paid, session, linked };
}

test('BIL-192 the link moves to the Customer that was paid on, when the linked one has no subscription', async () => {
  const { world, userId, link, session } = await paidElsewhere();

  await world.deliver('checkout.session.completed', session);

  expect(await world.listMappings()).toStrictEqual([link]);
  expect(await world.membership.readBilling(userId)).toMatchObject({
    membership: 'member',
  });
});

test.each(['active', 'canceled'])(
  'BIL-3 BIL-173 BIL-188 BIL-193 a linked Customer with a %s subscription that only Stripe knew keeps the link, and no second page is made',
  async (status) => {
    const { world, userId, url, session, linked } = await paidElsewhere(status);

    await world.deliver('checkout.session.completed', session);
    const next = await world.startCheckout(userId);

    expect(await world.listMappings()).toStrictEqual(linked);
    expect(next).not.toMatchObject({ kind: 'failed' });
    expect(world.fake.sessions.size).toBe(1);
    expect(await world.listOperations(userId)).toMatchObject([
      { state: 'open', url },
    ]);
  },
);

test('BIL-192 a subscription that has ended moves no link', async () => {
  const { world, subscription, linked } = await paidElsewhere();
  subscription.status = 'canceled';

  await world.deliver('customer.subscription.deleted', subscription);

  expect(await world.listMappings()).toStrictEqual(linked);
});

test('BIL-191 BIL-194 refreshes that meet ask for the open session once, and not again within 10 seconds', async () => {
  const world = await openWorld();
  const userId = newUser();
  await world.redirect(userId);
  await world.ageOperations(userId, { updatedAt: ago('1 minute') });
  const refresh = () => world.membership.refreshAccount(userId);
  // Holds both calls where each would claim the read.
  const operationRow = sql`
    SELECT
      id
    FROM
      billing_operation
    WHERE
      user_id = ${userId}
    FOR UPDATE
  `;

  await world.race(operationRow, refresh);
  await refresh();

  expect(world.fake.count('GET', SESSIONS)).toBe(1);
});

test('BIL-43 BIL-188 a Customer of one account is not linked to another that a subscription names', async () => {
  const world = await openWorld();
  const holder = await pay(world);
  await world.deliver('customer.subscription.created', holder.subscription);
  const other = newUser();
  await world.redirect(other);
  const subscription = world.fake.subscription({
    customer: holder.link.customerId,
    priceId: PRICE,
    status: 'active',
    metadata: { storyhand_user_id: other },
  });

  await world.deliver('customer.subscription.created', {
    id: subscription.id,
  });

  expect(await world.listMappings()).toStrictEqual([holder.link]);
});
