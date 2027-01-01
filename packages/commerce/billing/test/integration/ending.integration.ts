// The order to end a membership on the real database: one unfinished per account, part of the
// caller's transaction, and serialized with a checkout that begins at the same moment.
import { eq, sql } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';
import { createMembershipEnding } from '../../src/billing.module.js';
import { billingMembershipEnding } from '../../src/db/tables/index.js';
import { newUser, openWorld } from '../fixtures/billing-world.js';
import type { World } from '../fixtures/billing-world.js';
import { RETURN_URL } from '../fixtures/facts.js';

const SESSIONS = '/v1/checkout/sessions';
const ENDING = { kind: 'ending' };

/** An order as a caller stores it: in a transaction of its own. */
async function order(world: World, userId: string): Promise<void> {
  await world.database.db.transaction(async (tx) => {
    await createMembershipEnding().endMembership(tx, userId);
  });
}

/** A point that one side waits at until the other opens it. */
function latch() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    opened,
    open: () => {
      open();
    },
  };
}

async function listOrders(world: World, userId: string) {
  return await world.database.owner
    .select()
    .from(billingMembershipEnding)
    .where(eq(billingMembershipEnding.userId, userId));
}

test("BIL-205 an order is committed with the caller's transaction, unfinished", async () => {
  const world = await openWorld();
  const userId = newUser();

  await order(world, userId);

  expect(await listOrders(world, userId)).toStrictEqual([
    expect.objectContaining({ attemptedAt: null, finishedAt: null }),
  ]);
});

test('BIL-205 a caller that rolls back leaves no order', async () => {
  const world = await openWorld();
  const userId = newUser();

  const closing = world.database.db.transaction(async (tx) => {
    await createMembershipEnding().endMembership(tx, userId);
    throw new Error('the account was not closed');
  });

  await expect(closing).rejects.toThrow('the account was not closed');
  expect(await listOrders(world, userId)).toStrictEqual([]);
});

test('BIL-206 two closings at once leave one unfinished order', async () => {
  const world = await openWorld();
  const userId = newUser();
  const accountLock = sql`
    SELECT
      pg_advisory_xact_lock(hashtextextended (${`billing:${userId}`}, 0))
  `;

  await world.race(accountLock, () => order(world, userId));

  expect(await listOrders(world, userId)).toHaveLength(1);
});

test('BIL-206 an order beside a finished one is stored', async () => {
  const world = await openWorld();
  const userId = newUser();
  await order(world, userId);
  await world.database.owner
    .update(billingMembershipEnding)
    .set({ finishedAt: sql`now()` })
    .where(eq(billingMembershipEnding.userId, userId));

  await order(world, userId);

  expect(await listOrders(world, userId)).toHaveLength(2);
});

test('BIL-207 a checkout that begins while an order is being stored waits for it and is refused', async () => {
  const world = await openWorld();
  const userId = newUser();
  const stored = latch();
  const committed = latch();
  const closing = world.database.db.transaction(async (tx) => {
    await createMembershipEnding().endMembership(tx, userId);
    stored.open();
    await committed.opened;
  });
  await stored.opened;

  const started = world.startCheckout(userId);
  await world.database.waitUntilBlocked(1);
  committed.open();
  await closing;

  expect(await started).toStrictEqual(ENDING);
  expect(await world.listOperations(userId)).toStrictEqual([]);
  expect(world.fake.requests).toStrictEqual([]);
});

test('BIL-207 BIL-211 an order stored while Stripe makes the page sees the checkout, and the page is withheld', async () => {
  const world = await openWorld();
  const userId = newUser();
  const answer = world.fake.answer.bind(world.fake);
  vi.spyOn(world.fake, 'answer').mockImplementation(async (request) => {
    if (request.url.endsWith(SESSIONS)) {
      await order(world, userId);
    }
    return await answer(request);
  });

  const started = await world.startCheckout(userId);

  expect(started).toStrictEqual(ENDING);
  expect(await listOrders(world, userId)).toHaveLength(1);
  expect(await world.listOperations(userId)).toStrictEqual([
    expect.objectContaining({ state: 'open' }),
  ]);
});

test('BIL-209 BIL-210 after an order neither the page that exists nor the portal is handed out', async () => {
  const world = await openWorld();
  const userId = newUser();
  await world.link(userId, `cus_${userId}`);
  await world.redirect(userId);
  await order(world, userId);
  const before = world.fake.requests.length;

  const checkout = await world.startCheckout(userId);
  const portal = await world.checkout.openPortal({
    userId,
    returnUrl: RETURN_URL,
  });

  expect([checkout, portal]).toStrictEqual([ENDING, ENDING]);
  expect(world.fake.requests).toHaveLength(before);
});

test('BIL-231 BIL-103 the view says that an order is unfinished, until it is finished', async () => {
  const world = await openWorld();
  const userId = newUser();
  await order(world, userId);

  const ordered = await world.membership.readBilling(userId);
  await world.database.owner
    .update(billingMembershipEnding)
    .set({ finishedAt: sql`now()` })
    .where(eq(billingMembershipEnding.userId, userId));
  const finished = await world.membership.readBilling(userId);

  expect(ordered).toMatchObject({
    membershipEnding: true,
    canSubscribe: false,
    canManage: false,
  });
  expect(finished).toMatchObject({
    membershipEnding: false,
    canSubscribe: true,
  });
});
