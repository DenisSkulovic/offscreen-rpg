// What one sweep takes from Stripe and the real database, and what the command makes of it.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';
import { resolve } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { ago, newUser, openWorld } from '../fixtures/billing-world.js';
import type { World } from '../fixtures/billing-world.js';
import { PRICE } from '../fixtures/facts.js';

const RECONCILE = resolve(
  import.meta.dirname,
  '../../dist/src/reconcile.entry.js',
);
const OFFLINE = resolve(
  import.meta.dirname,
  '../fixtures/stripe-at-localhost.ts',
);
const UPDATED = 'customer.subscription.updated';
const DONE = {
  listed: 0,
  stored: 0,
  listing: 'complete',
  due: 0,
  taken: 0,
  failures: {},
  orders: { taken: 0, unfinished: 0, failures: {} },
  sweep: 'complete',
};

/** The world's stand-in Stripe over HTTP on this machine, until the case ends. */
async function serve({ fake }: World): Promise<number> {
  const server = createServer((request, response) => {
    answer(fake, request, response).catch(() => response.destroy());
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  onTestFinished(() => void server.close());
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the server has no port');
  }
  return address.port;
}

async function answer(
  fake: World['fake'],
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const body = await text(request);
  const result = await fake.answer(
    new Request(`http://stripe.test${request.url ?? ''}`, {
      method: request.method ?? 'GET',
      headers: Object.entries(request.headers).filter(
        (header): header is [string, string] => typeof header[1] === 'string',
      ),
      ...(body !== '' && { body }),
    }),
  );
  response.writeHead(result.status, { 'content-type': 'application/json' });
  response.end(result.body);
}

/** Runs the built command in a process of its own, without the webhook secret. */
async function reconcile(
  world: World,
  env: Readonly<Record<string, string>> = {},
) {
  const child = spawn(process.execPath, ['--import', OFFLINE, RECONCILE], {
    timeout: 8000,
    env: {
      DATABASE_URL: world.database.urls.runtime,
      STRIPE_SECRET_KEY: 'sk_test_fake',
      STRIPE_MEMBERSHIP_PRICE_ID: PRICE,
      FAKE_STRIPE_PORT: String(await serve(world)),
      ...env,
    },
  });
  const [stdout, stderr] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    once(child, 'close'),
  ]);
  const lines = stdout.trim() === '' ? [] : stdout.trim().split('\n');
  return {
    status: child.exitCode,
    reports: lines.map((line) => JSON.parse(line) as unknown),
    stderr: stderr.trim(),
  };
}

async function sweep(world: World) {
  return await world.sweep.reconcileBilling(() => undefined);
}

test('BIL-24 BIL-160 a payment whose message never arrived is shown after one sweep, behind more than a page of other messages', async () => {
  const world = await openWorld();
  const { userId, session } = await world.subscribe();
  world.fake.undelivered('checkout.session.completed', session);
  for (let i = 0; i < 100; i += 1) {
    world.fake.undelivered(UPDATED, { id: 'sub_gone' });
  }

  const report = await sweep(world);

  expect(report).toStrictEqual({
    ...DONE,
    listed: 101,
    stored: 101,
    due: 101,
    taken: 101,
  });
  expect(await world.membership.readBilling(userId)).toMatchObject({
    membership: 'member',
  });
});

test('BIL-161 a message that came to the webhook and is listed too is stored and worked off once', async () => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  const id = await world.store(UPDATED, subscription);
  world.fake.undelivered(UPDATED, subscription, id);

  const first = await sweep(world);
  const second = await sweep(world);

  expect(first).toMatchObject({ listed: 1, stored: 0, taken: 1 });
  expect(second).toStrictEqual({ ...DONE, listed: 1 });
  expect(await world.readEvent(id)).toMatchObject({ attempts: 1 });
});

test('BIL-121 BIL-154 a message that always fails does not hold up the others', async () => {
  const world = await openWorld();
  const { userId, subscription } = await world.subscribe();
  await world.link(userId, subscription.customer);
  // Its subscription is at another Price, whose product the key may never read.
  const other = world.fake.subscription({
    customer: subscription.customer,
    priceId: 'price_earlier',
    status: 'canceled',
  });
  world.fake.fail('/v1/prices', 'invalid_request', 99);
  const failing = world.fake.undelivered(UPDATED, other);
  await sweep(world);
  world.fake.undelivered(UPDATED, subscription);

  const report = await sweep(world);

  expect(report).toMatchObject({
    due: 2,
    taken: 2,
    failures: { parameter_invalid_empty: 1 },
  });
  expect(await world.readEvent(failing)).toMatchObject({ processedAt: null });
  expect(await world.membership.readBilling(userId)).toMatchObject({
    membership: 'member',
  });
});

test('BIL-86 BIL-122 an event that failed in one sweep is taken again by the next', async () => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  const id = await world.store(UPDATED, subscription);
  world.fake.fail('/v1/subscriptions/', 'server_error');

  const first = await sweep(world);
  const failed = await world.readEvent(id);
  const second = await sweep(world);

  expect(first).toMatchObject({ taken: 1, failures: { api_error: 1 } });
  expect(failed).toMatchObject({
    attempts: 1,
    claimedAt: null,
    lastError: 'api_error',
    processedAt: null,
    outcome: null,
  });
  expect(second).toMatchObject({ taken: 1, failures: {} });
  expect(await world.readEvent(id)).toMatchObject({
    attempts: 2,
    outcome: 'synced',
  });
});

test('BIL-88 BIL-119 the 900th failure gives the event up: its row keeps the code of the error, the sweep reports event_given_up', async () => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  const id = await world.store(UPDATED, subscription);
  await world.ageEvent(id, { attempts: 899 });
  world.fake.fail('/v1/subscriptions/', 'server_error');

  const report = await sweep(world);

  expect(report).toMatchObject({
    taken: 1,
    failures: { event_given_up: 1 },
  });
  expect(await world.readEvent(id)).toMatchObject({
    attempts: 900,
    lastError: 'api_error',
    outcome: 'failed',
  });
  expect(await world.listProcessed()).toStrictEqual([id]);
});

test('BIL-114 BIL-154 the events never attempted come first, then the least recently attempted, the ones just stored included', async () => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  const recent = await world.store(UPDATED, subscription);
  const earlier = await world.store(UPDATED, subscription);
  const untried = await world.store(UPDATED, subscription);
  await world.ageEvent(recent, { lastAttemptAt: ago('1 minute') });
  await world.ageEvent(earlier, { lastAttemptAt: ago('9 minutes') });

  const due = await world.stripeEvents.listUnprocessed(10);

  expect(due.map(({ id }) => id)).toStrictEqual([untried, earlier, recent]);
});

test('BIL-24 a sweep leaves a checkout without an answer to the account that asks next', async () => {
  const world = await openWorld();
  const userId = newUser();
  world.fake.fail('/v1/checkout/sessions', 'drop_after_effect');
  await world.startCheckout(userId);

  await sweep(world);

  expect(world.fake.count('POST', '/v1/checkout/sessions')).toBe(1);
  expect(await world.listOperations(userId)).toMatchObject([
    { state: 'pending' },
  ]);
});

test('BIL-25 BIL-123 BIL-165 BIL-166 the command prints a line for each report and exits 0 when nothing failed', async () => {
  const world = await openWorld();

  const run = await reconcile(world);

  expect(run).toStrictEqual({
    status: 0,
    reports: [{ ...DONE, sweep: 'running' }, DONE],
    stderr: '',
  });
});

test('BIL-89 BIL-124 the command exits 1 when an item failed: an event whose 900 processes died', async () => {
  const world = await openWorld();
  const id = await world.store(UPDATED, { id: 'sub_dead' });
  await world.ageEvent(id, { attempts: 900 });

  const run = await reconcile(world);

  expect(run.status).toBe(1);
  expect(run.reports.at(-1)).toStrictEqual({
    ...DONE,
    due: 1,
    taken: 1,
    failures: { event_given_up: 1 },
  });
});

test('BIL-229 BIL-124 the command exits 1 when a membership has not ended within an hour', async () => {
  const world = await openWorld();
  const { userId } = await world.subscribe();
  await world.order(userId);
  await world.ageOrders(userId, '61 minutes');
  world.fake.fail('/v1/', 'unreachable', 100);

  const run = await reconcile(world);

  expect(run.status).toBe(1);
  expect(run.reports.at(-1)).toMatchObject({
    failures: { membership_not_ended: 1 },
  });
});

test('BIL-124 the command exits 1 when billing is not configured', async () => {
  const world = await openWorld();

  const run = await reconcile(world, {
    STRIPE_SECRET_KEY: '',
    STRIPE_MEMBERSHIP_PRICE_ID: '',
  });

  expect(run).toStrictEqual({
    status: 1,
    reports: [],
    stderr: 'billing is not configured',
  });
});

test('BIL-124 the command exits 1 when the database cannot be reached, and does not print its password', async () => {
  const world = await openWorld();

  const run = await reconcile(world, {
    DATABASE_URL: 'postgres://u:secret-canary@127.0.0.1:1/db',
  });

  expect(run.status).toBe(1);
  expect(run.stderr).toMatch(/^reconcile failed: /);
  expect(run.stderr).not.toContain('secret-canary');
});
