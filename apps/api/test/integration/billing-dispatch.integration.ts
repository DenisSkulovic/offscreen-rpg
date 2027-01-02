// Stripe's webhook over the built application, a real database and a real broker. Every event is of
// a type that Billing settles without asking Stripe, so no request leaves the machine.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test, vi } from 'vitest';
import { createStripeClient, type BillingConfig } from '@offscreen/billing';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { createLogger } from '@offscreen/observability';
import { createApp } from '../../src/app.js';
import { authnOver, ORIGIN } from '../fixtures/api-app.js';
import { openQueues, relay } from '../fixtures/broker.js';
import { inMemory } from '../fixtures/in-memory.js';

const CONFIG: BillingConfig = {
  secretKey: 'sk_test_api',
  webhookSecret: 'whsec_api_test',
  offer: {
    offerId: 'membership-monthly',
    interval: 'month',
    quantity: 1,
    stripePriceId: 'price_api',
  },
};
const SOON = { timeout: 3_000, interval: 50 };

let fx: TestDatabase;
beforeAll(async () => {
  fx = await createTestDatabase();
});
afterAll(() => fx.close());

/** The app as it serves Stripe, with the broker of `brokerUrl`, and what it warned. */
async function serving(brokerUrl: string) {
  const database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: fx.urls.runtime }, 'api'),
    () => undefined,
  );
  const warnings: unknown[] = [];
  const logger = createLogger(
    { serviceName: 'game-api', level: 'warn' },
    {
      write: (line) => {
        warnings.push(/"msg":"([^"]*)"/.exec(line)?.[1]);
      },
    },
  );
  const app = await createApp(database, authnOver(database.db), ORIGIN, {
    logger,
    billing: { ...CONFIG, brokerUrl },
  });
  const { fetch, url } = await inMemory(app);
  const stripe = createStripeClient(CONFIG);
  const deliver = async (id: string) => {
    const body = JSON.stringify({
      id,
      object: 'event',
      type: 'charge.succeeded',
      livemode: false,
      created: 1,
      data: { object: { id: 'ch_1' } },
    });
    const response = await fetch(`${url}/api/billing/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': stripe.webhooks.generateTestHeaderString({
          payload: body,
          secret: CONFIG.webhookSecret,
        }),
      },
      body,
    });
    return response.status;
  };
  const ready = async () => (await fetch(`${url}/healthz/ready`)).status;
  return { app, deliver, ready, warnings };
}

async function storedEvent(id: string) {
  const owner = await fx.openClient('owner');
  const { rows } = await owner.query<{
    attempts: number;
    processed_at: Date | null;
  }>(
    'select attempts, processed_at from billing_event where stripe_event_id = $1',
    [id],
  );
  return rows;
}

test('API-71 API-92 an accepted event, a repeated one too, is handed to the broker and not processed', async () => {
  const queues = await openQueues();
  const api = await serving(queues.url);

  // The connection opens in the background: the first deliveries may come before it.
  await vi.waitFor(async () => {
    assert.equal(await api.deliver('evt_handed'), 200);
    assert.equal(await queues.take(), '{"eventId":"evt_handed"}');
  }, SOON);
  await api.app.close();

  assert.deepEqual(await storedEvent('evt_handed'), [
    { attempts: 0, processed_at: null },
  ]);
});

test('API-135 a broker that is down changes no start, no readiness and no answer, and the event stays stored', async () => {
  const api = await serving('amqp://api:secret@127.0.0.1:1/billing');

  assert.equal(await api.ready(), 200);
  assert.equal(await api.deliver('evt_unsent'), 200);
  await vi.waitFor(() => {
    assert.deepEqual(api.warnings, ['billing event dispatch failed']);
  }, SOON);
  await api.app.close();

  assert.deepEqual(await storedEvent('evt_unsent'), [
    { attempts: 0, processed_at: null },
  ]);
});

test('API-58 a stop waits for the event being handed over, and it arrives', async () => {
  const queues = await openQueues();
  const broker = await relay(queues.url);
  const api = await serving(broker.url);
  await vi.waitFor(async () => {
    await api.deliver('evt_first');
    assert.equal(await queues.take(), '{"eventId":"evt_first"}');
  }, SOON);
  // The broker takes what it is sent and answers nothing.
  broker.hold();
  assert.equal(await api.deliver('evt_under_way'), 200);

  let stopped = false;
  const stopping = api.app.close().then(() => (stopped = true));
  await new Promise((resolve) => setTimeout(resolve, 200));
  const stoppedWhileHeld = stopped;
  broker.release();
  await stopping;

  assert.equal(stoppedWhileHeld, false);
  // Each try above hands evt_first over again, so copies of it may still be queued ahead.
  const queued: string[] = [];
  for (let body = await queues.take(); body; body = await queues.take()) {
    queued.push(body);
  }
  assert.deepEqual(
    queued.filter((body) => body !== '{"eventId":"evt_first"}'),
    ['{"eventId":"evt_under_way"}'],
  );
});
