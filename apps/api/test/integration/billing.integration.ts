// The billing routes over the built application, without a database: every case here is
// decided before Billing touches storage (signature, mode, session, owner tag, registration).
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { test } from 'vitest';
import { createStripeClient, type BillingConfig } from '@offscreen/billing';
import type { CreateAppOptions } from '../../src/app.js';
import {
  ORIGIN,
  signedIn as lookup,
  withApp as serve,
} from '../fixtures/api-app.js';
import { bodyOf, type Client } from '../fixtures/in-memory.js';

const SECRET = 'whsec_api_test';
// No case here gets as far as the broker: its address answers nothing.
const CONFIG: BillingConfig & NonNullable<CreateAppOptions['billing']> = {
  brokerUrl: 'amqp://api:secret@127.0.0.1:1/billing',
  secretKey: 'sk_test_api',
  webhookSecret: 'whsec_api_test',
  offer: {
    offerId: 'membership-monthly',
    interval: 'month',
    quantity: 1,
    stripePriceId: 'price_api',
  },
};
// Only to sign test deliveries; no request leaves the process.
const stripe = createStripeClient(CONFIG);

const withApp = (
  run: (client: Client, owner: string) => Promise<void>,
  { billing = true, signedIn = false } = {},
) =>
  serve(
    {
      billing: billing ? CONFIG : undefined,
      ...(signedIn && { lookup }),
    },
    ({ owner, ...client }) => run(client, owner),
  );

const event = (livemode: boolean) =>
  JSON.stringify({
    id: 'evt_1',
    object: 'event',
    type: 'invoice.paid',
    livemode,
    created: 1,
    data: { object: { id: 'in_1' } },
  });

async function webhook(
  { fetch, url }: Client,
  body: string,
  signature?: string,
) {
  const response = await fetch(`${url}/api/billing/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(signature && { 'stripe-signature': signature }),
    },
    body,
  });
  return { status: response.status, body: await bodyOf(response) };
}

// The database here is an empty object: any write would fail, so a 400 proves nothing was recorded.
test('API-70 API-77 the webhook needs no session or Origin and verifies the exact raw bytes first', async () => {
  await withApp(async (client) => {
    const body = event(true);
    // Whitespace that a JSON parser and re-serializer would lose is part of what is signed.
    const spaced = body.replace('{', '{ ');
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: spaced,
      secret: SECRET,
    });
    const verified = await webhook(client, spaced, signature);
    assert.equal(verified.status, 400);
    assert.equal(verified.body.code, 'livemode_refused');
    const wrong = await webhook(client, body, signature);
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.code, 'invalid_signature');
    const missing = await webhook(client, body);
    assert.equal(missing.body.code, 'invalid_signature');
  });
});

test('API-71 API-77 an event that cannot be stored is not acknowledged, so Stripe delivers it again', async () => {
  await withApp(async (client) => {
    const body = event(false);
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: SECRET,
    });
    const response = await webhook(client, body, signature);
    assert.equal(response.status, 500);
  });
});

test('API-77 a webhook body over 256 KiB is refused before it is read', async () => {
  await withApp(async (client) => {
    const response = await webhook(
      client,
      `{"x":"${'a'.repeat(300 * 1024)}"}`,
      't=1,v1=x',
    );
    assert.equal(response.status, 413);
  });
});

test('API-75 without billing settings the billing routes do not exist', async () => {
  await withApp(
    async ({ fetch, url }, owner) => {
      for (const [method, path] of [
        ['GET', '/api/billing'],
        ['POST', '/api/billing/checkout'],
        ['POST', '/api/billing/webhook'],
      ] as const) {
        const response = await fetch(`${url}${path}`, {
          method,
          headers: {
            origin: ORIGIN,
            'x-offscreen-owner': owner,
            'content-type': 'application/json',
          },
          body: method === 'POST' ? '{}' : null,
        });
        assert.equal(response.status, 404, `${method} ${path}`);
      }
    },
    { billing: false, signedIn: true },
  );
});

test('API-76 the account routes require a session and the owner tag', async () => {
  await withApp(async ({ fetch, url }) => {
    assert.equal((await fetch(`${url}/api/billing`)).status, 401);
  });
  await withApp(
    async ({ fetch, url }) => {
      const response = await fetch(`${url}/api/billing/checkout`, {
        method: 'POST',
        headers: { origin: ORIGIN },
      });
      assert.equal(response.status, 428);
    },
    { signedIn: true },
  );
});

// The event is signed and would be refused for its mode: the 415 comes before its signature is read.
test('API-98 the webhook refuses an encoded body', async () => {
  await withApp(async ({ fetch, url }) => {
    const body = event(true);
    const response = await fetch(`${url}/api/billing/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-encoding': 'gzip',
        'stripe-signature': stripe.webhooks.generateTestHeaderString({
          payload: body,
          secret: SECRET,
        }),
      },
      body: gzipSync(body),
    });
    assert.equal(response.status, 415);
    assert.equal((await bodyOf(response)).code, 'unsupported_media_type');
  });
});
