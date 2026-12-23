import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import {
  billing,
  CUSTOMER,
  eventRow,
  moves,
  owner,
  PRICE,
  projected,
  projectedInvoice,
  SECRET,
  ticket,
  USER,
} from '../../test/fixtures/facts.js';
import { EventRepository } from './event.repository.js';
import { StripeEventService } from './stripe-event.service.js';

function made(facts: Parameters<typeof billing>[0], fake = new FakeStripe()) {
  const parts = billing(facts, fake);
  const service = new StripeEventService(
    new EventRepository(parts.db),
    parts.client,
    parts.projection,
    parts.checkout,
  );
  return { ...parts, service };
}

const claim = (values: Parameters<typeof eventRow>[0] | null = {}) => ({
  statement: /^update "billing_event" set "claimed_at" = now\(\).*returning/,
  answer: values === null ? [] : [eventRow(values)],
});
const finished = (outcome: string) => ({
  statement:
    /^update "billing_event" set "claimed_at" = \$1, "processed_at" = now\(\), "outcome"/,
  values: [outcome],
});
const storedEvent = (isNew: boolean) => ({
  statement: /^insert into "billing_event".*on conflict do nothing/,
  answer: isNew ? [{ stripe_event_id: 'evt_1' }] : [],
});
const sessionOperation = {
  statement: /^select "id" from "billing_operation"/,
  answer: [{ id: 'op' }],
};

/** Processes the claimed event over `facts`. */
const process = (
  facts: Parameters<typeof billing>[0],
  fake = new FakeStripe(),
) => made(facts, fake).service.processEvent('evt_1');

/** A session of the fake for our Customer. */
const sessionIn = (fake: FakeStripe) =>
  fake.client().checkout.sessions.create({
    mode: 'subscription',
    customer: CUSTOMER,
    client_reference_id: USER,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  });

describe('receiving', () => {
  const signed = (options = {}, secret = SECRET) =>
    new FakeStripe().event(
      'customer.subscription.updated',
      { id: 'sub_1', object: 'subscription' },
      secret,
      { id: 'evt_1', ...options },
    );

  test('BIL-11 a missing, wrong or tampered signature is refused and nothing is stored', async () => {
    const event = signed();
    for (const [body, signature] of [
      [event.body, undefined],
      [event.body, signed({}, 'whsec_other').signature],
      [event.body.replace('sub_1', 'sub_2'), event.signature],
    ] as const) {
      const { service } = made([]);
      assert.deepEqual(await service.receiveEvent(body, signature), {
        status: 'invalid_signature',
      });
    }
  });

  test('BIL-12 a live-mode event is refused and nothing is stored', async () => {
    const event = signed({ livemode: true });
    const { service } = made([]);
    assert.deepEqual(await service.receiveEvent(event.body, event.signature), {
      status: 'livemode_refused',
    });
  });

  test('BIL-13 BIL-31 an event is stored by its identity alone, and a repeated one says so', async () => {
    const event = signed();
    for (const isNew of [true, false]) {
      const { service, statements, fake } = made([storedEvent(isNew)]);
      assert.deepEqual(
        await service.receiveEvent(event.body, event.signature),
        { status: 'accepted', eventId: 'evt_1', duplicate: !isNew },
      );
      const [insert] = statements;
      assert.deepEqual(insert?.values.slice(0, 3), [
        'evt_1',
        'customer.subscription.updated',
        'sub_1',
      ]);
      assert.ok(!JSON.stringify(insert.values).includes('object'));
      const delivered: unknown = JSON.parse(event.body);
      assert.ok(
        typeof delivered === 'object' &&
          delivered !== null &&
          'created' in delivered &&
          typeof delivered.created === 'number',
      );
      assert.ok(
        insert.values.includes(
          new Date(delivered.created * 1000).toISOString(),
        ),
      );
      assert.equal(statements.length, 1);
      assert.deepEqual(fake.requests, []);
    }
  });

  test('BIL-13 an event that could not be stored is not accepted', async () => {
    const event = signed();
    const { service } = made([
      { ...storedEvent(true), answer: new Error('connection lost') },
    ]);
    await assert.rejects(service.receiveEvent(event.body, event.signature));
  });

  test('BIL-11 a body that is not an event is an error, not a refused signature', async () => {
    const { service, stripe } = made([]);
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: 'not json',
      secret: SECRET,
    });
    await assert.rejects(service.receiveEvent('not json', signature));
  });
});

describe('processing', () => {
  test('BIL-14 an event someone else holds or finished is skipped', async () => {
    assert.deepEqual(await process([claim(null)]), { status: 'skipped' });
  });

  test('BIL-14 BIL-35 an event whose ten claims all died fails without asking Stripe', async () => {
    const fake = new FakeStripe();
    assert.deepEqual(
      await process([claim({ attempts: 11 }), finished('failed')], fake),
      { status: 'processed', outcome: 'failed' },
    );
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-15 an unhandled event is finished as ignored', async () => {
    const fake = new FakeStripe();
    assert.deepEqual(
      await process(
        [claim({ type: 'customer.created' }), finished('ignored')],
        fake,
      ),
      { status: 'processed', outcome: 'ignored' },
    );
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-14 an object Stripe no longer has ends the event as gone', async () => {
    assert.deepEqual(await process([claim(), ticket, finished('gone')]), {
      status: 'processed',
      outcome: 'gone',
    });
  });

  for (const [attempts, last] of [
    [1, false],
    [10, true],
  ] as const) {
    test(`BIL-14 BIL-35 a failure on attempt ${String(attempts)} ${last ? 'is the last' : 'is left for the sweep'}`, async () => {
      const fake = new FakeStripe();
      fake.fail('/v1/subscriptions/', 'server_error');
      const failed = {
        statement: last
          ? /^update "billing_event" set "claimed_at" = \$1, "last_error" = \$2, "processed_at" = now\(\), "outcome" = \$3/
          : /^update "billing_event" set "claimed_at" = \$1, "last_error" = \$2 where/,
        values: ['api_error', ...(last ? ['failed'] : [])],
      };
      assert.deepEqual(
        await process([claim({ attempts }), ticket, failed], fake),
        { status: 'failed', code: 'api_error' },
      );
    });
  }

  test('BIL-16 BIL-20 a Checkout Session event syncs from the session Stripe has now', async () => {
    const fake = new FakeStripe();
    const session = await sessionIn(fake);
    assert.deepEqual(
      await process(
        [
          claim({ type: 'checkout.session.completed', objectId: session.id }),
          { ...sessionOperation, answer: [] },
          finished('synced'),
        ],
        fake,
      ),
      { status: 'processed', outcome: 'synced' },
    );
  });

  test("BIL-20 a completed session's operation succeeds and its subscription is synced", async () => {
    const fake = new FakeStripe();
    const session = await sessionIn(fake);
    const subscription = fake.completeCheckout(session.id, { priceId: PRICE });
    assert.deepEqual(
      await process(
        [
          claim({ type: 'checkout.session.completed', objectId: session.id }),
          sessionOperation,
          moves('succeeded'),
          ticket,
          { ...owner(), times: 2 },
          projected(subscription.id, USER),
          projectedInvoice(USER),
          finished('synced'),
        ],
        fake,
      ),
      { status: 'processed', outcome: 'synced' },
    );
  });

  test("BIL-20 an expired session's operation expires", async () => {
    const fake = new FakeStripe();
    const session = await sessionIn(fake);
    Object.assign(fake.sessions.get(session.id) ?? {}, { status: 'expired' });
    assert.deepEqual(
      await process(
        [
          claim({ type: 'checkout.session.expired', objectId: session.id }),
          sessionOperation,
          moves('expired'),
          finished('synced'),
        ],
        fake,
      ),
      { status: 'processed', outcome: 'synced' },
    );
  });

  test('BIL-14 BIL-19 an invoice event reads that invoice again', async () => {
    const fake = new FakeStripe();
    const { latest_invoice: invoice } = fake.subscription({
      customer: CUSTOMER,
      priceId: PRICE,
      status: 'active',
    });
    assert.deepEqual(
      await process(
        [
          claim({ type: 'invoice.paid', objectId: invoice }),
          ticket,
          owner(null),
          finished('unmapped_customer'),
        ],
        fake,
      ),
      { status: 'processed', outcome: 'unmapped_customer' },
    );
    assert.equal(fake.requests[0]?.path, `/v1/invoices/${String(invoice)}`);
  });

  test('BIL-24 the unprocessed events listed are the stored ones, at most as many as asked', async () => {
    const { service } = made([
      {
        statement: /^select "stripe_event_id" from "billing_event" where/,
        values: [3],
        answer: [{ stripe_event_id: 'evt_1' }],
      },
    ]);
    assert.deepEqual(await service.listUnprocessed(3), [{ id: 'evt_1' }]);
  });
});
