// What one sweep takes from the real database, in which order, and what the command makes of it.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { ago, newUser, openWorld } from '../fixtures/billing-world.js';
import type { World } from '../fixtures/billing-world.js';
import { PRICE, SECRET } from '../fixtures/facts.js';

const RECONCILE = resolve(
  import.meta.dirname,
  '../../dist/src/reconciling/reconcile.entry.js',
);
const UPDATED = 'customer.subscription.updated';
const NONE = { taken: 0, failures: [] };
const ONE = { taken: 1, failures: [] };

/** Runs the built command in a process of its own: about half a second for each start. */
function reconcile(world: World, env: Readonly<Record<string, string>> = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [RECONCILE], {
    encoding: 'utf8',
    timeout: 8000,
    env: {
      DATABASE_URL: world.database.urls.runtime,
      STRIPE_SECRET_KEY: 'sk_test_fake',
      STRIPE_WEBHOOK_SECRET: SECRET,
      STRIPE_MEMBERSHIP_PRICE_ID: PRICE,
      ...env,
    },
  });
  return { status, stdout: stdout.trim(), stderr: stderr.trim() };
}

test('BIL-86 BIL-122 an event that failed in one sweep is taken again by the next', async () => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  const id = await world.store(UPDATED, subscription);
  await world.ageEvent(id, { receivedAt: ago('2 minutes') });
  world.fake.fail('/v1/subscriptions/', 'server_error');

  const first = await world.membership.reconcileBilling();
  const failed = await world.readEvent(id);
  const second = await world.membership.reconcileBilling();

  expect(first.events).toStrictEqual({ taken: 1, failures: ['api_error'] });
  expect(failed).toMatchObject({
    attempts: 1,
    claimedAt: null,
    lastError: 'api_error',
    processedAt: null,
    outcome: null,
  });
  expect(second.events).toStrictEqual(ONE);
  expect(await world.readEvent(id)).toMatchObject({
    attempts: 2,
    outcome: 'synced',
  });
});

test('BIL-88 BIL-119 the tenth failure gives the event up: its row keeps the code of the error, the sweep reports event_given_up', async () => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  const id = await world.store(UPDATED, subscription);
  await world.ageEvent(id, { attempts: 9, receivedAt: ago('2 minutes') });
  world.fake.fail('/v1/subscriptions/', 'server_error');

  const { events } = await world.membership.reconcileBilling();

  expect(events).toStrictEqual({ taken: 1, failures: ['event_given_up'] });
  expect(await world.readEvent(id)).toMatchObject({
    attempts: 10,
    lastError: 'api_error',
    outcome: 'failed',
  });
  expect(await world.listProcessed()).toStrictEqual([id]);
});

test('BIL-24 BIL-114 BIL-154 a sweep of two takes the events of a minute ago that were never attempted, then the least recently attempted', async () => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  const recent = await world.store(UPDATED, subscription);
  const earlier = await world.store(UPDATED, subscription);
  const untried = await world.store(UPDATED, subscription);
  const young = await world.store(UPDATED, subscription);
  const receivedAt = ago('1 hour');
  await world.ageEvent(recent, { receivedAt, lastAttemptAt: ago('1 minute') });
  await world.ageEvent(earlier, {
    receivedAt,
    lastAttemptAt: ago('9 minutes'),
  });
  await world.ageEvent(untried, { receivedAt: ago('61 seconds') });
  await world.ageEvent(young, { receivedAt: ago('50 seconds') });

  await world.membership.reconcileBilling(2);
  const firstTwo = await world.listProcessed();
  await world.membership.reconcileBilling();

  expect(firstTwo.sort()).toStrictEqual([earlier, untried].sort());
  const all = await world.listProcessed();
  expect(all.sort()).toStrictEqual([earlier, recent, untried].sort());
});

test('BIL-113 a sweep opens the session of a checkout whose answer was lost', async () => {
  const world = await openWorld();
  const userId = newUser();
  world.fake.fail('/v1/checkout/sessions', 'drop_after_effect');
  await world.startCheckout(userId);

  const { operations } = await world.membership.reconcileBilling();

  expect(operations).toStrictEqual(ONE);
  const [stripeObjectId] = world.fake.sessions.keys();
  expect(await world.listOperations(userId)).toMatchObject([
    { state: 'open', stripeObjectId },
  ]);
});

test('BIL-68 BIL-115 a sweep checks the checkout past its expiry, and leaves the one before it', async () => {
  const world = await openWorld();
  const { userId } = await world.subscribe();
  const other = newUser();
  await world.redirect(other);
  await world.ageOperations(userId, { expiresAt: ago('1 second') });

  const { checkouts } = await world.membership.reconcileBilling();

  expect(checkouts).toStrictEqual(ONE);
  expect(world.fake.count('GET', '/v1/checkout/sessions')).toBe(1);
  expect(await world.listOperations(userId)).toMatchObject([
    { state: 'succeeded' },
  ]);
  expect(await world.listOperations(other)).toMatchObject([{ state: 'open' }]);
});

test.each([
  { synced: 'an hour ago', at: ago('1 hour') },
  { synced: 'never', at: null },
])(
  'BIL-24 BIL-116 a sweep of one takes the Customer synced $synced before the one synced a minute ago',
  async ({ at }) => {
    const world = await openWorld();
    const recent = await world.subscribe();
    const quiet = await world.subscribe();
    await world.ageCustomer(recent.userId, ago('1 minute'));
    await world.ageCustomer(quiet.userId, at);

    const { customers } = await world.membership.reconcileBilling(1);

    expect(customers).toStrictEqual(ONE);
    expect(await world.membership.readBilling(quiet.userId)).toMatchObject({
      membership: 'member',
    });
    expect(await world.membership.readBilling(recent.userId)).toMatchObject({
      membership: 'not_member',
    });
  },
);

test('BIL-25 BIL-123 the command prints its sweep and exits 0 when nothing failed', async () => {
  const world = await openWorld();
  const run = reconcile(world);

  expect(run).toStrictEqual({
    status: 0,
    stdout: JSON.stringify({
      operations: NONE,
      events: NONE,
      checkouts: NONE,
      customers: NONE,
    }),
    stderr: '',
  });
});

test('BIL-89 BIL-124 the command exits 1 when an item failed: an event whose ten processes died', async () => {
  const world = await openWorld();
  const id = await world.store(UPDATED, { id: 'sub_dead' });
  await world.ageEvent(id, { attempts: 10, receivedAt: ago('1 hour') });

  const run = reconcile(world);

  expect(run).toStrictEqual({
    status: 1,
    stdout: JSON.stringify({
      operations: NONE,
      events: { taken: 1, failures: ['event_given_up'] },
      checkouts: NONE,
      customers: NONE,
    }),
    stderr: '',
  });
});

test('BIL-124 the command exits 1 when billing is not configured', async () => {
  const world = await openWorld();
  const run = reconcile(world, {
    STRIPE_SECRET_KEY: '',
    STRIPE_WEBHOOK_SECRET: '',
    STRIPE_MEMBERSHIP_PRICE_ID: '',
  });

  expect(run).toStrictEqual({
    status: 1,
    stdout: '',
    stderr: 'billing is not configured',
  });
});

test('BIL-124 the command exits 1 when the database cannot be reached, and does not print its password', async () => {
  const world = await openWorld();
  const run = reconcile(world, {
    DATABASE_URL: 'postgres://u:secret-canary@127.0.0.1:1/db',
  });

  expect(run).toMatchObject({ status: 1, stdout: '' });
  expect(run.stderr).toMatch(/^reconcile failed: /);
  expect(run.stderr).not.toContain('secret-canary');
});
