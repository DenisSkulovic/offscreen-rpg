import { expect, test, vi } from 'vitest';
import { AT, CUSTOMER, SECRET, USER } from '../../test/fixtures/facts.js';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import { BillingStripeClient } from './stripe.client.js';

const BODY = '{"id":"evt_1","object":"event","type":"invoice.paid"}';
const SIGNED_AT = 1_797_940_800;
const FORGED = { type: 'StripeSignatureVerificationError' };

/** The real SDK over the in-memory Stripe; `laterS` is how long after the signature it is. */
function setup(laterS = 0) {
  vi.useFakeTimers({ toFake: ['Date'], now: AT.getTime() + laterS * 1000 });
  const fake = new FakeStripe();
  const stripe = fake.client();
  return {
    billingStripeClient: new BillingStripeClient(stripe, SECRET),
    fake,
    sign: (secret: string) =>
      stripe.webhooks.generateTestHeaderString({
        payload: BODY,
        secret,
        timestamp: SIGNED_AT,
      }),
  };
}

test.each([
  { form: 'text', body: BODY },
  { form: 'bytes', body: Buffer.from(BODY) },
])(
  'BIL-11 a delivery signed with the webhook secret is accepted as $form',
  ({ body }) => {
    const { billingStripeClient, sign } = setup();

    const event = billingStripeClient.verifyEvent(body, sign(SECRET));

    expect(event).toStrictEqual(JSON.parse(BODY));
  },
);

test.each([
  { wrong: 'secret', body: BODY, secret: 'whsec_other' },
  { wrong: 'last byte', body: `${BODY} `, secret: SECRET },
  { wrong: 'spacing', body: BODY.replace(':', ': '), secret: SECRET },
])(
  'BIL-11 a delivery with another $wrong than was signed is refused',
  ({ body, secret }) => {
    const { billingStripeClient, sign } = setup();

    const signature = sign(secret);

    expect(() => billingStripeClient.verifyEvent(body, signature)).toThrow(
      expect.objectContaining(FORGED),
    );
  },
);

test('BIL-11 a delivery without a signature is refused', () => {
  const { billingStripeClient } = setup();

  expect(() => billingStripeClient.verifyEvent(BODY, '')).toThrow(
    expect.objectContaining(FORGED),
  );
});

test("BIL-77 a signature is accepted for Stripe's five minutes", () => {
  const { billingStripeClient, sign } = setup(300);

  const event = billingStripeClient.verifyEvent(BODY, sign(SECRET));

  expect(event.id).toBe('evt_1');
});

test("BIL-77 a signature older than Stripe's five minutes is refused", () => {
  const { billingStripeClient, sign } = setup(301);

  const signature = sign(SECRET);

  expect(() => billingStripeClient.verifyEvent(BODY, signature)).toThrow(
    expect.objectContaining(FORGED),
  );
});

test('BIL-45 BIL-55 a create is sent with the given key and request', async () => {
  const { billingStripeClient, fake } = setup();

  await billingStripeClient.createCustomer(
    { metadata: { storyhand_user_id: USER } },
    'key_1',
  );
  await billingStripeClient.createCheckoutSession(
    { customer: CUSTOMER, expires_at: SIGNED_AT + 3600 },
    'key_2',
  );

  expect(fake.requests).toStrictEqual([
    { method: 'POST', path: '/v1/customers', key: 'key_1' },
    { method: 'POST', path: '/v1/checkout/sessions', key: 'key_2' },
  ]);
  expect(fake.sent).toStrictEqual([
    { 'metadata[storyhand_user_id]': USER },
    { customer: CUSTOMER, expires_at: '1797944400' },
  ]);
});

test('BIL-46 the search is for the account as one quoted value, whatever it holds', async () => {
  const { billingStripeClient, fake } = setup();

  await billingStripeClient.searchCustomersByUser("a'b\\c");

  expect(fake.requests).toStrictEqual([
    { method: 'GET', path: '/v1/customers/search', key: undefined },
  ]);
  expect(fake.sent).toStrictEqual([
    { query: "metadata['storyhand_user_id']:'a\\'b\\\\c'" },
  ]);
});

test('BIL-10 the portal is opened for the Customer, returning to the given URL', async () => {
  const { billingStripeClient, fake } = setup();

  await billingStripeClient.createPortalSession({
    customer: CUSTOMER,
    returnUrl: 'https://storyhand.test/back',
  });

  expect(fake.requests[0]?.path).toBe('/v1/billing_portal/sessions');
  expect(fake.sent).toStrictEqual([
    { customer: CUSTOMER, return_url: 'https://storyhand.test/back' },
  ]);
});

test('BIL-16 BIL-145 a subscription is read with its latest invoice', async () => {
  const { billingStripeClient, fake } = setup();
  const { id } = fake.subscription({
    customer: CUSTOMER,
    priceId: 'price_1',
    status: 'canceled',
  });

  const subscription = await billingStripeClient.readSubscription(id);

  expect(subscription).toMatchObject({ id, latest_invoice: { id: 'in_2' } });
});

test('BIL-23 BIL-57 every subscription of the Customer is listed with its latest invoice, ended ones and later pages too', async () => {
  const { billingStripeClient, fake } = setup();
  Array.from({ length: 21 }, () =>
    fake.subscription({
      customer: CUSTOMER,
      priceId: 'price_1',
      status: 'canceled',
    }),
  );
  fake.subscription({
    customer: 'cus_2',
    priceId: 'price_1',
    status: 'active',
  });

  const subscriptions = await billingStripeClient.listSubscriptions(CUSTOMER);

  expect(subscriptions).toHaveLength(21);
  expect(subscriptions.at(-1)).toMatchObject({
    id: 'sub_1',
    latest_invoice: { id: 'in_2' },
  });
  expect(fake.sent[0]).toMatchObject({ customer: CUSTOMER, status: 'all' });
});

test.each([
  {
    read: 'readCheckoutSession',
    id: 'cs_1',
    path: '/v1/checkout/sessions/cs_1',
  },
  { read: 'readInvoice', id: 'in_1', path: '/v1/invoices/in_1' },
] as const)(
  'BIL-9 BIL-81 $read asks Stripe for the object by its id',
  async ({ read, id, path }) => {
    const { billingStripeClient, fake } = setup();

    const object = billingStripeClient[read](id);

    await expect(object).rejects.toMatchObject({ code: 'resource_missing' });
    expect(fake.requests).toStrictEqual([
      { method: 'GET', path, key: undefined },
    ]);
  },
);
