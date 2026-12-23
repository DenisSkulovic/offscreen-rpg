// What the client sends to Stripe and which deliveries it accepts, through the real SDK
// over the in-memory fake.
import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import { BillingStripeClient } from './stripe.client.js';

const SECRET = 'whsec_test_secret';

function made() {
  const fake = new FakeStripe();
  const stripe = fake.client();
  return { fake, stripe, client: new BillingStripeClient(stripe, SECRET) };
}
const calls = (fake: FakeStripe) =>
  fake.requests.map(({ method, path, key }, at) => ({
    method,
    path,
    key,
    sent: fake.sent[at],
  }));

describe('a delivery', () => {
  const body = '{"id":"evt_1","object":"event","type":"invoice.paid"}';

  test('BIL-11 is accepted only for the exact bytes signed with the webhook secret', () => {
    const { client, stripe } = made();
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: SECRET,
    });
    assert.equal(client.verifyEvent(body, signature).id, 'evt_1');
    assert.equal(client.verifyEvent(Buffer.from(body), signature).id, 'evt_1');
    const other = stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: 'whsec_other',
    });
    for (const [wrongBody, wrongSignature] of [
      [body, other],
      [body, ''],
      [`${body} `, signature],
      [JSON.stringify(JSON.parse(body), null, 1), signature],
    ] as const) {
      assert.throws(() => client.verifyEvent(wrongBody, wrongSignature), {
        type: 'StripeSignatureVerificationError',
      });
    }
  });

  test("BIL-11 is refused once its signature is older than Stripe's five minutes", () => {
    const { client, stripe } = made();
    const signedAt = 1_800_000_000;
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: SECRET,
      timestamp: signedAt,
    });
    mock.timers.enable({ apis: ['Date'], now: (signedAt + 300) * 1000 });
    try {
      assert.equal(client.verifyEvent(body, signature).id, 'evt_1');
      mock.timers.setTime((signedAt + 301) * 1000);
      assert.throws(() => client.verifyEvent(body, signature), {
        type: 'StripeSignatureVerificationError',
      });
    } finally {
      mock.timers.reset();
    }
  });
});

test("BIL-3 BIL-5 a create is sent with the operation's key", async () => {
  const { fake, client } = made();
  await client.createCustomer(
    { metadata: { storyhand_user_id: 'user_1' } },
    'key_1',
  );
  await client.createCheckoutSession(
    {
      customer: 'cus_1',
      mode: 'subscription',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    },
    'key_2',
  );
  assert.deepEqual(
    calls(fake).map(({ path, key }) => [path, key]),
    [
      ['/v1/customers', 'key_1'],
      ['/v1/checkout/sessions', 'key_2'],
    ],
  );
  assert.deepEqual(fake.sent[0], { 'metadata[storyhand_user_id]': 'user_1' });
  assert.equal(fake.sent.at(1)?.customer, 'cus_1');
});

test('BIL-4 the search is for the account as one quoted value, whatever it holds', async () => {
  const { fake, client } = made();
  await client.searchCustomersByUser("a'b\\c");
  assert.deepEqual(calls(fake), [
    {
      method: 'GET',
      path: '/v1/customers/search',
      key: undefined,
      sent: { query: "metadata['storyhand_user_id']:'a\\'b\\\\c'" },
    },
  ]);
});

test('BIL-10 the portal is opened for the Customer, returning to the given URL', async () => {
  const { fake, client } = made();
  await client.createPortalSession('cus_1', 'https://storyhand.test/back');
  assert.equal(fake.requests[0]?.path, '/v1/billing_portal/sessions');
  assert.deepEqual(fake.sent, [
    { customer: 'cus_1', return_url: 'https://storyhand.test/back' },
  ]);
});

test('BIL-16 subscriptions of every status are read with their latest invoice', async () => {
  const { fake, client } = made();
  const { id, latest_invoice } = fake.subscription({
    customer: 'cus_1',
    priceId: 'price_1',
    status: 'canceled',
  });
  const one = await client.retrieveSubscription(id);
  const all = await client.listSubscriptions('cus_1');
  assert.equal(all.data.length, 1);
  for (const read of [one, ...all.data]) {
    assert.ok(typeof read.latest_invoice === 'object' && read.latest_invoice);
    assert.equal(read.latest_invoice.id, latest_invoice);
  }
  assert.equal(fake.sent.at(1)?.customer, 'cus_1');
  assert.equal(fake.sent.at(1)?.status, 'all');
});

test('BIL-9 BIL-16 a session and an invoice are read by their ids', async () => {
  const { fake, client } = made();
  await assert.rejects(client.retrieveCheckoutSession('cs_1'));
  await assert.rejects(client.retrieveInvoice('in_1'));
  assert.deepEqual(
    fake.requests.map(({ method, path }) => [method, path]),
    [
      ['GET', '/v1/checkout/sessions/cs_1'],
      ['GET', '/v1/invoices/in_1'],
    ],
  );
});
