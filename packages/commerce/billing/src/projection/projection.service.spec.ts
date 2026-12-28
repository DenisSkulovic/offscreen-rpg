import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import {
  billing,
  clock,
  CUSTOMER,
  owner,
  PRICE,
  projected,
  projectedInvoice,
  synced,
  ticket,
  USER,
} from '../../test/fixtures/facts.js';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import {
  INVOICE_OF_FIRST_PAYMENT,
  LINK_MOVES,
} from '../../test/fixtures/first-payment-cases.js';
import { ProjectionRepository } from './projection.repository.js';
import { ProjectionService } from './projection.service.js';

/** The first subscription a fresh fake holds and its invoice; `changes` replace its defaults. */
function makeStripe(
  changes: Partial<Parameters<FakeStripe['subscription']>[0]> = {},
): FakeStripe {
  const fake = new FakeStripe();
  fake.subscription({
    customer: CUSTOMER,
    priceId: PRICE,
    status: 'active',
    ...changes,
  });
  return fake;
}

function setup(facts: readonly ExpectedStatement[], fake: FakeStripe) {
  const { db, client, statements } = billing(facts, fake);
  return {
    projectionService: new ProjectionService(
      db,
      new ProjectionRepository(),
      client,
      PRICE,
      clock,
    ),
    statements,
    paths: () => fake.requests.map(({ path }) => path),
  };
}

/** A subscription bought at the Price the offer sold before, of the same product. */
function makeEarlierStripe(): FakeStripe {
  const fake = new FakeStripe();
  fake.prices.set('price_earlier', fake.productOf(PRICE));
  fake.subscription({
    customer: CUSTOMER,
    priceId: 'price_earlier',
    status: 'active',
  });
  return fake;
}

/** The writes of one sync of that subscription, up to its invoice. */
function writtenWithOffer(offerId: string | null): ExpectedStatement[] {
  return [
    ticket,
    { ...owner(), times: 2 },
    projected('sub_1', USER, 'price_earlier', offerId, 'active', 7n),
    projectedInvoice('in_2', 7n),
  ];
}

function priceReads(paths: readonly string[]): string[] {
  return paths.filter((path) => path.startsWith('/v1/prices/'));
}

test('BIL-16 BIL-18 BIL-19 BIL-145 a subscription is written with its latest invoice under the ticket taken before the read', async () => {
  const { projectionService, statements } = setup(
    [
      ticket,
      { ...owner(), times: 2 },
      projected('sub_1', USER, PRICE, 'membership-monthly', 'active', 7n),
      projectedInvoice('in_2', USER, 'paid', 900, 'eur', 7n),
    ],
    makeStripe({ metadata: { storyhand_user_id: USER } }),
  );

  const outcome = await projectionService.syncSubscription('sub_1');

  expect(outcome).toBe('synced');
  expect(statements[0]?.text).toContain('nextval');
});

test('BIL-140 an invoice is written, then its subscription is synced under a later ticket', async () => {
  const { projectionService, paths } = setup(
    [
      ticket,
      { ...ticket, answer: [{ ticket: '8' }] },
      { ...owner(), times: 3 },
      projectedInvoice('in_2', 'sub_1', 'open', 0, 7n),
      projected('sub_1', 8n),
      projectedInvoice('in_2', 8n),
    ],
    makeStripe({ invoiceStatus: 'open' }),
  );

  const outcome = await projectionService.syncInvoice('in_2');

  expect(outcome).toBe('synced');
  expect(paths()).toStrictEqual([
    '/v1/invoices/in_2',
    '/v1/subscriptions/sub_1',
  ]);
});

test('BIL-140 an invoice without a subscription is written alone', async () => {
  const fake = makeStripe();
  Object.assign(fake.invoices.get('in_2') ?? {}, { parent: null });
  const { projectionService, paths } = setup(
    [ticket, owner(), projectedInvoice('in_2', 7n)],
    fake,
  );

  const outcome = await projectionService.syncInvoice('in_2');

  expect(outcome).toBe('synced');
  expect(paths()).toStrictEqual(['/v1/invoices/in_2']);
});

test('BIL-16 BIL-145 a subscription Stripe has not invoiced yet is written without an invoice', async () => {
  const fake = makeStripe({ status: 'trialing' });
  Object.assign(fake.subscriptions.get('sub_1') ?? {}, {
    latest_invoice: null,
  });
  const { projectionService } = setup(
    [ticket, owner(), projected('sub_1', 'trialing', 7n)],
    fake,
  );

  const outcome = await projectionService.syncSubscription('sub_1');

  expect(outcome).toBe('synced');
});

test('BIL-17 a subscription and an invoice of an unmapped Customer are not projected', async () => {
  const { projectionService, paths } = setup(
    [
      { ...ticket, times: 3 },
      { ...owner(null), times: 3 },
    ],
    makeStripe(),
  );

  const outcomes = [
    await projectionService.syncSubscription('sub_1'),
    await projectionService.syncInvoice('in_2'),
  ];

  expect(outcomes).toStrictEqual(['unmapped_customer', 'unmapped_customer']);
  expect(paths()).toStrictEqual([
    '/v1/subscriptions/sub_1',
    '/v1/invoices/in_2',
    '/v1/subscriptions/sub_1',
  ]);
});

test('BIL-186 BIL-189 the invoice of a first payment is projected once its subscription has linked the Customer', async () => {
  const fake = makeStripe({ metadata: { storyhand_user_id: USER } });
  const { projectionService } = setup(INVOICE_OF_FIRST_PAYMENT, fake);

  const outcome = await projectionService.syncInvoice('in_2');

  expect(outcome).toBe('synced');
});

test.each(LINK_MOVES)(
  'BIL-192 BIL-193 with a subscription that is $subscription the link $link',
  async ({ subscription: status, facts, outcome, asked }) => {
    const fake = makeStripe({ status, metadata: { storyhand_user_id: USER } });
    const { projectionService, paths } = setup(facts, fake);

    const result = await projectionService.syncSubscription('sub_1');

    expect(result).toBe(outcome);
    expect(paths()).toStrictEqual(asked);
  },
);

test('BIL-17 an invoice that names no Customer is not projected', async () => {
  const fake = makeStripe();
  Object.assign(fake.invoices.get('in_2') ?? {}, {
    customer: null,
    parent: null,
  });
  const { projectionService } = setup([ticket], fake);

  const outcome = await projectionService.syncInvoice('in_2');

  expect(outcome).toBe('unmapped_customer');
});

test('BIL-95 a subscription and an invoice naming another account are not projected', async () => {
  const named = { storyhand_user_id: 'user_2' };
  const { projectionService, paths } = setup(
    [
      { ...ticket, times: 2 },
      { ...owner(), times: 2 },
    ],
    makeStripe({ metadata: named, invoiceMetadata: named }),
  );

  const outcomes = [
    await projectionService.syncSubscription('sub_1'),
    await projectionService.syncInvoice('in_2'),
  ];

  expect(outcomes).toStrictEqual(['owner_mismatch', 'owner_mismatch']);
  expect(paths()).toStrictEqual([
    '/v1/subscriptions/sub_1',
    '/v1/invoices/in_2',
  ]);
});

test('BIL-96 a live-mode subscription and invoice are not projected', async () => {
  const { projectionService } = setup(
    [
      { ...ticket, times: 2 },
      { ...owner(), times: 2 },
    ],
    makeStripe({ livemode: true }),
  );

  const outcomes = [
    await projectionService.syncSubscription('sub_1'),
    await projectionService.syncInvoice('in_2'),
  ];

  expect(outcomes).toStrictEqual(['livemode_refused', 'livemode_refused']);
});

test('BIL-18 a sync that gets no ticket reads nothing from Stripe', async () => {
  const lost = new Error('connection lost');
  const { projectionService, paths } = setup(
    [{ ...ticket, answer: lost, times: 3 }],
    makeStripe(),
  );

  const syncs = await Promise.allSettled([
    projectionService.syncSubscription('sub_1'),
    projectionService.syncInvoice('in_2'),
    projectionService.syncCustomer(CUSTOMER),
  ]);

  expect(syncs.map(({ status }) => status)).toStrictEqual([
    'rejected',
    'rejected',
    'rejected',
  ]);
  expect(paths()).toStrictEqual([]);
});

test('BIL-23 BIL-57 every subscription of the Customer is synced, then the Customer is marked synced', async () => {
  const fake = makeStripe({ status: 'canceled' });
  fake.subscription({ customer: CUSTOMER, priceId: PRICE, status: 'active' });
  const { projectionService, statements } = setup(
    [
      ticket,
      { ...owner(), times: 4 },
      projected('sub_1', 'canceled', 7n),
      projectedInvoice('in_2', 7n),
      projected('sub_3', 'active', 7n),
      projectedInvoice('in_4', 7n),
      { ...synced, values: [CUSTOMER] },
    ],
    fake,
  );

  await projectionService.syncCustomer(CUSTOMER);

  expect(statements.at(-1)?.text).toMatch(/^update "billing_customer"/);
});

test('BIL-23 BIL-57 a Customer with more subscriptions than one answer of Stripe holds is read to the end', async () => {
  const fake = new FakeStripe();
  const ids = Array.from(
    { length: 45 },
    () =>
      fake.subscription({
        customer: CUSTOMER,
        priceId: PRICE,
        status: 'active',
      }).id,
  );
  const { projectionService, statements } = setup(
    [
      ticket,
      { ...owner(), times: 90 },
      ...ids.map((id) => projected(id)),
      { ...projectedInvoice(), times: 45 },
      synced,
    ],
    fake,
  );

  await projectionService.syncCustomer(CUSTOMER);

  expect(
    statements.filter(({ text }) =>
      text.includes('into "billing_subscription"'),
    ),
  ).toHaveLength(45);
});

test('BIL-108 a Customer whose projection could not be written is not marked synced', async () => {
  const lost = new Error('connection lost');
  const { projectionService } = setup(
    [ticket, owner(), { ...projected('sub_1'), answer: lost }],
    makeStripe(),
  );

  const syncing = projectionService.syncCustomer(CUSTOMER);

  await expect(syncing).rejects.toHaveProperty('cause', lost);
});

test("BIL-93 a subscription at an earlier Price of the offer's product is written with the offer", async () => {
  const { projectionService } = setup(
    writtenWithOffer('membership-monthly'),
    makeEarlierStripe(),
  );

  const outcome = await projectionService.syncSubscription('sub_1');

  expect(outcome).toBe('synced');
});

test("BIL-156 a subscription at the offer's own Price is written without asking for the product", async () => {
  const fake = makeStripe();
  fake.fail('/v1/prices', 'server_error');
  const { projectionService, paths } = setup(
    [
      ticket,
      { ...owner(), times: 2 },
      projected('sub_1', USER, PRICE, 'membership-monthly', 'active', 7n),
      projectedInvoice('in_2', 7n),
    ],
    fake,
  );

  await projectionService.syncSubscription('sub_1');

  expect(priceReads(paths())).toStrictEqual([]);
});

test('BIL-157 a subscription at another Price is not written while the product cannot be read', async () => {
  const fake = makeEarlierStripe();
  fake.fail('/v1/prices', 'server_error');
  const { projectionService, statements } = setup([ticket, owner()], fake);

  const syncing = projectionService.syncSubscription('sub_1');

  await expect(syncing).rejects.toHaveProperty('type', 'StripeAPIError');
  expect(statements).toHaveLength(2);
});

test('BIL-158 a Price that Stripe does not have fails the sync under its own code', async () => {
  const fake = makeEarlierStripe();
  fake.prices.set(PRICE, null);
  const { projectionService, statements } = setup([ticket, owner()], fake);

  const syncing = projectionService.syncSubscription('sub_1');

  await expect(syncing).rejects.toHaveProperty(
    'name',
    'membership_price_missing',
  );
  expect(statements).toHaveLength(2);
});

test('BIL-159 the product is read until Stripe answers, and then no more', async () => {
  const fake = makeEarlierStripe();
  fake.fail('/v1/prices', 'server_error');
  const written = writtenWithOffer('membership-monthly');
  const { projectionService, paths } = setup(
    [ticket, owner(), ...written, ...written],
    fake,
  );

  await Promise.allSettled([projectionService.syncSubscription('sub_1')]);
  await projectionService.syncSubscription('sub_1');
  await projectionService.syncSubscription('sub_1');

  expect(priceReads(paths())).toStrictEqual([
    `/v1/prices/${PRICE}`,
    `/v1/prices/${PRICE}`,
  ]);
});
