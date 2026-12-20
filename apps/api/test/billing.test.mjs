// The billing routes over the built application, without a database: every case here is
// decided before Billing touches storage (signature, mode, session, owner tag, registration).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuth, deriveOwnerTag } from '@offscreen/authn';
import { createStripeClient } from '@offscreen/billing';
import { createApp } from '../dist/src/app.js';

const ORIGIN = 'http://localhost:3000';
const SECRET = 'whsec_api_test';
const CONFIG = {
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
const user = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };

async function withApp(run, { billing = true, signedIn = false } = {}) {
  const database = {
    close: async () => undefined,
    db: {},
    checkConnection: async () => undefined,
  };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'billing-route-placeholder-secret-12345',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  if (signedIn) {
    auth.api.getSession = async () => ({ user, session: { id: 's-1' } });
  }
  const app = await createApp(database, auth, ORIGIN, {
    billing: billing ? CONFIG : undefined,
  });
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  try {
    await run(url, deriveOwnerTag(auth.ownerTagKey, user.id, 's-1'));
  } finally {
    await app.close();
  }
}

const event = (livemode) =>
  JSON.stringify({
    id: 'evt_1',
    object: 'event',
    type: 'invoice.paid',
    livemode,
    created: 1,
    data: { object: { id: 'in_1' } },
  });

async function webhook(url, body, signature) {
  const response = await fetch(`${url}/api/billing/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(signature && { 'stripe-signature': signature }),
    },
    body,
  });
  return { status: response.status, body: await response.json() };
}

// The database here is an empty object: any write would fail, so a 400 proves nothing was recorded.
test('API-70 API-77 the webhook needs no session or Origin and verifies the exact raw bytes first', async () => {
  await withApp(async (url) => {
    const body = event(true);
    // Whitespace that a JSON parser and re-serializer would lose is part of what is signed.
    const spaced = body.replace('{', '{ ');
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: spaced,
      secret: SECRET,
    });
    const verified = await webhook(url, spaced, signature);
    assert.equal(verified.status, 400);
    assert.equal(verified.body.code, 'livemode_refused');
    const wrong = await webhook(url, body, signature);
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.code, 'invalid_signature');
    const missing = await webhook(url, body, undefined);
    assert.equal(missing.body.code, 'invalid_signature');
  });
});

test('API-71 API-77 an event that cannot be stored is not acknowledged, so Stripe delivers it again', async () => {
  await withApp(async (url) => {
    const body = event(false);
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: SECRET,
    });
    const response = await webhook(url, body, signature);
    assert.equal(response.status, 500);
  });
});

test('API-77 a webhook body over 256 KiB is refused before it is read', async () => {
  await withApp(async (url) => {
    const response = await webhook(
      url,
      `{"x":"${'a'.repeat(300 * 1024)}"}`,
      't=1,v1=x',
    );
    assert.equal(response.status, 413);
  });
});

test('API-75 without billing settings the billing routes do not exist', async () => {
  await withApp(
    async (url, owner) => {
      for (const [method, path] of [
        ['GET', '/api/billing'],
        ['POST', '/api/billing/checkout'],
        ['POST', '/api/billing/webhook'],
      ]) {
        const response = await fetch(`${url}${path}`, {
          method,
          headers: {
            origin: ORIGIN,
            'x-offscreen-owner': owner,
            'content-type': 'application/json',
          },
          body: method === 'POST' ? '{}' : undefined,
        });
        assert.equal(response.status, 404, `${method} ${path}`);
      }
    },
    { billing: false, signedIn: true },
  );
});

test('API-76 the account routes require a session and the owner tag', async () => {
  await withApp(async (url) => {
    assert.equal((await fetch(`${url}/api/billing`)).status, 401);
  });
  await withApp(
    async (url) => {
      const response = await fetch(`${url}/api/billing/checkout`, {
        method: 'POST',
        headers: { origin: ORIGIN },
      });
      assert.equal(response.status, 428);
    },
    { signedIn: true },
  );
});

test('API-75 a partial billing set or a live key refuses startup, naming settings only', async () => {
  const { readConfig } = await import('../dist/src/config/env.schema.js');
  assert.equal(readConfig({}).billing, null);
  const full = {
    STRIPE_SECRET_KEY: 'sk_test_abc',
    STRIPE_WEBHOOK_SECRET: 'whsec_abc',
    STRIPE_MEMBERSHIP_PRICE_ID: 'price_abc',
  };
  assert.equal(readConfig(full).billing.offer.stripePriceId, 'price_abc');
  for (const env of [
    { STRIPE_SECRET_KEY: 'sk_test_abc' },
    { ...full, STRIPE_SECRET_KEY: 'sk_live_abc' },
  ]) {
    assert.throws(
      () => readConfig(env),
      (error) =>
        /^Invalid API configuration: .*STRIPE_/.test(error.message) &&
        !error.message.includes('_abc'),
    );
  }
});
