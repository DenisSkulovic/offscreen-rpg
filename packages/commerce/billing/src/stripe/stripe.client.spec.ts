import { expect, test, vi } from 'vitest';
import { AT, CUSTOMER, SECRET, USER } from '../../test/fixtures/facts.js';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import { watch } from '../../test/fixtures/watch.js';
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

/** The client with the time limit that these cases specify. */
interface LimitedClient extends BillingStripeClient {
  withinTimeLimit: <T>(ms: number, work: () => Promise<T>) => Promise<T>;
}

/** The client as the application creates it, over a Stripe of its own and a clock that is stepped. */
function setupTimed(): {
  billingStripeClient: LimitedClient;
  fake: FakeStripe;
} {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const fake = new FakeStripe();
  const stripe = fake.client({ timeout: 20_000, maxNetworkRetries: 2 });
  return {
    billingStripeClient: new BillingStripeClient(stripe, SECRET),
    fake,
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

test.each([
  { limits: 'one limit', outer: 10_000, inner: 30_000 },
  { limits: 'a shorter one inside', outer: 30_000, inner: 10_000 },
])(
  'BIL-175 BIL-176 a call without an answer ends as a lost connection when the time of $limits does, not before',
  async ({ outer, inner }) => {
    const { billingStripeClient, fake } = setupTimed();
    fake.hold('/v1/prices');

    const call = watch(
      billingStripeClient.withinTimeLimit(
        outer,
        async () =>
          await billingStripeClient.withinTimeLimit(
            inner,
            async () => await billingStripeClient.readPrice('price_1'),
          ),
      ),
    );
    await vi.advanceTimersByTimeAsync(9999);
    const before = call.state();
    await vi.advanceTimersByTimeAsync(1);

    expect(before).toBe('waiting');
    expect(call.error()).toMatchObject({
      type: 'StripeConnectionError',
      rawType: undefined,
    });
  },
);

test('BIL-176 a call that is not sent when the time ends is never sent', async () => {
  const { billingStripeClient, fake } = setupTimed();

  const call = watch(
    billingStripeClient.withinTimeLimit(10_000, async () => {
      await vi.advanceTimersByTimeAsync(10_000);
      return await billingStripeClient.readPrice('price_1');
    }),
  );
  await vi.advanceTimersByTimeAsync(0);

  expect(call.error()).toMatchObject({ type: 'StripeConnectionError' });
  expect(fake.requests).toStrictEqual([]);
});

test('BIL-176 a list asks for no further page once the time has ended', async () => {
  const { billingStripeClient, fake } = setupTimed();
  Array.from({ length: 41 }, () =>
    fake.subscription({
      customer: CUSTOMER,
      priceId: 'price_1',
      status: 'canceled',
    }),
  );
  const first = fake.hold('/v1/subscriptions');
  const second = fake.hold('/v1/subscriptions');

  const call = watch(
    billingStripeClient.withinTimeLimit(
      10_000,
      async () => await billingStripeClient.listSubscriptions(CUSTOMER),
    ),
  );
  first.release();
  await second.read;
  await vi.advanceTimersByTimeAsync(10_000);
  second.release();
  await vi.advanceTimersByTimeAsync(0);

  expect(call.state()).toBe('failed');
  expect(fake.requests).toHaveLength(2);
});

test('BIL-175 an answered call leaves no timer behind', async () => {
  const { billingStripeClient } = setupTimed();

  await billingStripeClient.withinTimeLimit(
    10_000,
    async () => await billingStripeClient.readPrice('price_1'),
  );

  expect(vi.getTimerCount()).toBe(0);
});

test('BIL-177 a call under a limit is sent once, also after a server error', async () => {
  const { billingStripeClient, fake } = setupTimed();
  fake.fail('/v1/prices', 'server_error', 3);

  const call = watch(
    billingStripeClient.withinTimeLimit(
      10_000,
      async () => await billingStripeClient.readPrice('price_1'),
    ),
  );
  await vi.advanceTimersByTimeAsync(10_000);

  expect(call.state()).toBe('failed');
  expect(fake.requests).toHaveLength(1);
});

test('BIL-41 BIL-42 BIL-175 the limit of one call does not touch another made at the same time', async () => {
  const { billingStripeClient, fake } = setupTimed();
  fake.hold('/v1/invoices');
  fake.fail('/v1/prices', 'server_error', 2);
  const slow = fake.hold('/v1/subscriptions');

  const limited = watch(
    billingStripeClient.withinTimeLimit(
      10_000,
      async () => await billingStripeClient.readInvoice('in_1'),
    ),
  );
  const retried = watch(billingStripeClient.readPrice('price_1'));
  const patient = watch(billingStripeClient.listSubscriptions(CUSTOMER));
  await vi.advanceTimersByTimeAsync(15_000);
  slow.release();
  await vi.advanceTimersByTimeAsync(0);

  expect(limited.state()).toBe('failed');
  expect(retried.state()).toBe('answered');
  expect(patient.state()).toBe('answered');
});

test('BIL-41 BIL-175 a call made by work that outlived its limited request is retried as any other', async () => {
  const { billingStripeClient, fake } = setupTimed();
  fake.fail('/v1/prices', 'server_error', 2);
  let resume: () => void = () => undefined;
  const answered = new Promise<void>((resolve) => (resume = resolve));

  const left = await billingStripeClient.withinTimeLimit(10_000, () =>
    Promise.resolve({
      call: watch(
        answered.then(
          async () => await billingStripeClient.readPrice('price_1'),
        ),
      ),
    }),
  );
  await vi.advanceTimersByTimeAsync(20_000);
  resume();
  await vi.advanceTimersByTimeAsync(2000);

  expect(left.call.state()).toBe('answered');
  expect(fake.requests).toHaveLength(3);
});
