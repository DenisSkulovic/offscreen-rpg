import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import {
  billing,
  CUSTOMER,
  owner,
  PRICE,
  projected,
  projectedInvoice,
  synced,
  ticket,
  USER,
} from '../../test/fixtures/facts.js';
import { ProjectionRepository } from './projection.repository.js';
import { ProjectionService } from './projection.service.js';

const service = (
  facts: Parameters<typeof billing>[0],
  fake = new FakeStripe(),
) => {
  const { db, client } = billing(facts, fake);
  return new ProjectionService(new ProjectionRepository(db), client, PRICE);
};

/** A subscription in the fake, of our Customer unless told otherwise. */
const subscriptionIn = (
  fake: FakeStripe,
  values: Partial<Parameters<FakeStripe['subscription']>[0]> = {},
) =>
  fake.subscription({
    customer: CUSTOMER,
    priceId: PRICE,
    status: 'active',
    ...values,
  });
const invoiceOf = (subscription: { latest_invoice: string | null }) =>
  subscription.latest_invoice ?? '';

describe('projecting', () => {
  test('BIL-16 BIL-18 BIL-19 a subscription is written with its invoice under the ticket taken before the read', async () => {
    const fake = new FakeStripe();
    const { id } = subscriptionIn(fake, {
      metadata: { storyhand_user_id: USER },
    });
    const projection = service(
      [
        ticket,
        { ...owner(), times: 2 },
        projected(id, USER, PRICE, 'membership-monthly', 'active', 7n),
        projectedInvoice(USER, 'paid', 900, 'eur', 7n),
      ],
      fake,
    );
    assert.equal(await projection.syncSubscription(id), 'synced');
  });

  test('BIL-19 an invoice is written, then its subscription is synced under a later ticket', async () => {
    const fake = new FakeStripe();
    const subscription = subscriptionIn(fake, { invoiceStatus: 'open' });
    const { id } = subscription;
    const invoice = invoiceOf(subscription);
    const projection = service(
      [
        ticket,
        { ...ticket, answer: [{ ticket: '8' }] },
        { ...owner(), times: 3 },
        projectedInvoice(invoice, id, 'open', 0, 7n),
        projected(id, 8n),
        projectedInvoice(invoice, 8n),
      ],
      fake,
    );
    assert.equal(await projection.syncInvoice(invoice), 'synced');
  });

  test('BIL-17 an invoice of an unmapped Customer ends there', async () => {
    const fake = new FakeStripe();
    const invoice = invoiceOf(subscriptionIn(fake));
    const projection = service([ticket, owner(null)], fake);
    assert.equal(await projection.syncInvoice(invoice), 'unmapped_customer');
    assert.equal(fake.count('GET', '/v1/subscriptions'), 0);
  });

  test('BIL-16 a subscription Stripe has not invoiced yet is written without an invoice', async () => {
    const fake = new FakeStripe();
    const subscription = subscriptionIn(fake, { status: 'trialing' });
    subscription.latest_invoice = null;
    const projection = service(
      [ticket, owner(), projected(subscription.id, 'trialing', 7n)],
      fake,
    );
    assert.equal(await projection.syncSubscription(subscription.id), 'synced');
  });

  test('BIL-17 an invoice that names no Customer belongs to no account and is not projected', async () => {
    const fake = new FakeStripe();
    const invoice = invoiceOf(subscriptionIn(fake));
    Object.assign(fake.invoices.get(invoice) ?? {}, { customer: null });
    assert.equal(
      await service([ticket], fake).syncInvoice(invoice),
      'unmapped_customer',
    );
  });

  test('BIL-19 an invoice without a subscription is written alone', async () => {
    const fake = new FakeStripe();
    const invoice = invoiceOf(subscriptionIn(fake));
    Object.assign(fake.invoices.get(invoice) ?? {}, { parent: null });
    const projection = service(
      [ticket, owner(), projectedInvoice(invoice, 7n)],
      fake,
    );
    assert.equal(await projection.syncInvoice(invoice), 'synced');
    assert.equal(fake.count('GET', '/v1/subscriptions'), 0);
  });

  for (const [name, values, facts, outcome] of [
    ['of an unmapped Customer', {}, [owner(null)], 'unmapped_customer'],
    [
      'naming another account',
      { metadata: { storyhand_user_id: 'user_2' } },
      [owner()],
      'owner_mismatch',
    ],
    ['that is live-mode', { livemode: true }, [owner()], 'livemode_refused'],
  ] as const) {
    test(`BIL-17 a subscription ${name} is not projected, nor is its invoice`, async () => {
      const fake = new FakeStripe();
      const { id } = subscriptionIn(fake, values);
      const projection = service([ticket, ...facts], fake);
      assert.equal(await projection.syncSubscription(id), outcome);
    });
  }

  test('BIL-17 an invoice whose metadata names another account is not projected, nor is its subscription read', async () => {
    const fake = new FakeStripe();
    const subscription = subscriptionIn(fake, {
      invoiceMetadata: { storyhand_user_id: 'user_2' },
    });
    const projection = service([ticket, owner()], fake);
    assert.equal(
      await projection.syncInvoice(invoiceOf(subscription)),
      'owner_mismatch',
    );
    assert.equal(fake.count('GET', '/v1/subscriptions'), 0);
  });

  test('BIL-18 without a ticket nothing is read from Stripe', async () => {
    const fake = new FakeStripe();
    const lost = { ...ticket, answer: new Error('connection lost') };
    await assert.rejects(service([lost], fake).syncSubscription('sub_1'));
    await assert.rejects(service([lost], fake).syncInvoice('in_1'));
    await assert.rejects(service([lost], fake).syncCustomer(CUSTOMER));
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-6 BIL-23 every subscription of the Customer is projected under one ticket, then the Customer is marked synced', async () => {
    const fake = new FakeStripe();
    const first = subscriptionIn(fake, { status: 'canceled' });
    const second = subscriptionIn(fake);
    const projection = service(
      [
        ticket,
        { ...owner(), times: 4 },
        projected(first.id, 7n),
        projectedInvoice(invoiceOf(first), 7n),
        projected(second.id, 7n),
        projectedInvoice(invoiceOf(second), 7n),
        { ...synced, values: [CUSTOMER] },
      ],
      fake,
    );
    await projection.syncCustomer(CUSTOMER);
  });

  test('BIL-6 BIL-23 a Customer with more subscriptions than one answer of Stripe holds is read to the end', async () => {
    const fake = new FakeStripe();
    const ids = Array.from({ length: 45 }, () => subscriptionIn(fake).id);
    const projection = service(
      [
        ticket,
        { ...owner(), times: 2 * ids.length },
        ...ids.map((id) => ({ ...projected(id), times: 1 })),
        { ...projectedInvoice(), times: ids.length },
        synced,
      ],
      fake,
    );
    await projection.syncCustomer(CUSTOMER);
  });

  test('BIL-23 a Customer whose projection could not be written is not marked synced', async () => {
    const fake = new FakeStripe();
    subscriptionIn(fake);
    const projection = service(
      [
        ticket,
        owner(),
        {
          statement: /^insert into "billing_subscription"/,
          answer: new Error('connection lost'),
        },
      ],
      fake,
    );
    await assert.rejects(projection.syncCustomer(CUSTOMER));
  });
});
