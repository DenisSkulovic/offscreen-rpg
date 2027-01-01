import { expect, test, vi } from 'vitest';
import {
  attempted,
  billing,
  CUSTOMER,
  finished,
  inFlight,
  mapping,
  owner,
  PRICE,
  ticket,
  USER,
} from '../../test/fixtures/facts.js';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import { must } from '../../test/fixtures/must.js';
import { EndingRepository } from './ending.repository.js';
import { MembershipCancellationService } from './membership-cancellation.service.js';

const ORDER = { id: 'order_1', userId: USER };
const RECORDS = {
  statement: /^select .* from "billing_subscription" where/,
};
/** What storing the cancelled subscription reads and writes. */
const STORING = [
  ticket,
  { statement: /^update "billing_subscription" set "status"/ },
  ticket,
  owner(),
  { statement: /^insert into "billing_subscription"/ },
  owner(),
  { statement: /^insert into "billing_invoice"/ },
];

function setup(script: Parameters<typeof billing>[0], fake = new FakeStripe()) {
  const { db, client, checkout, projection, statements } = billing(
    script,
    fake,
  );
  return {
    membershipCancellationService: new MembershipCancellationService(
      db,
      new EndingRepository(),
      checkout,
      projection,
      client,
    ),
    statements,
  };
}

/** An account with one active subscription at Stripe. */
function makeSubscribed() {
  const fake = new FakeStripe();
  const subscription = fake.subscription({
    customer: CUSTOMER,
    priceId: PRICE,
    status: 'active',
  });
  return { fake, subscription };
}

/** Active subscriptions of one Customer, listed by Stripe from the last to the first. */
function makeSubscriptions(count: number) {
  const fake = new FakeStripe();
  const subscriptions = Array.from({ length: count }, () =>
    fake.subscription({
      customer: CUSTOMER,
      priceId: PRICE,
      status: 'active',
    }),
  );
  return { fake, subscriptions };
}

test('BIL-218 BIL-219 BIL-222 each subscription is read, cancelled and stored, and the order finished', async () => {
  const { fake, subscription } = makeSubscribed();
  const { membershipCancellationService } = setup(
    [attempted, inFlight(), RECORDS, mapping(), ...STORING, finished],
    fake,
  );

  const failed = await membershipCancellationService.carryOut(ORDER);

  expect(failed).toBeUndefined();
  expect(
    fake.requests.map(({ method, path }) => `${method} ${path}`),
  ).toStrictEqual([
    'GET /v1/subscriptions',
    `GET /v1/subscriptions/${subscription.id}`,
    `DELETE /v1/subscriptions/${subscription.id}`,
    `GET /v1/subscriptions/${subscription.id}`,
  ]);
});

test('BIL-221 BIL-222 when the checkout cannot be looked at, the subscriptions are cancelled all the same and the order stays unfinished', async () => {
  const { fake, subscription } = makeSubscribed();
  const lost = {
    ...inFlight(),
    answer: new Error('lost'),
  };
  const { membershipCancellationService } = setup(
    [attempted, lost, RECORDS, mapping(), ...STORING],
    fake,
  );

  const failed = await membershipCancellationService.carryOut(ORDER);

  expect(failed).toBe('Error');
  expect(fake.subscriptions.get(subscription.id)?.status).toBe('canceled');
});

test('BIL-232 a subscription whose answers never come leaves the others their time', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const { fake, subscriptions } = makeSubscriptions(2);
  const [other, slow] = subscriptions;
  const held = fake.hold(`/v1/subscriptions/${must(slow).id}`);
  const { membershipCancellationService } = setup(
    [attempted, inFlight(), RECORDS, mapping(), ...STORING],
    fake,
  );

  const order = membershipCancellationService.carryOut(ORDER);
  await held.read;
  await vi.advanceTimersByTimeAsync(20_000);

  await expect(order).resolves.toBe('StripeConnectionError');
  expect(fake.subscriptions.get(must(other).id)?.status).toBe('canceled');
});

test('BIL-226 a Stripe that answers for no subscription has 20 seconds of an order, which stays unfinished', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const { fake, subscriptions } = makeSubscriptions(6);
  const first = fake.hold('/v1/subscriptions/');
  subscriptions.slice(1).forEach(() => fake.hold('/v1/subscriptions/'));
  const { membershipCancellationService } = setup(
    [attempted, inFlight(), RECORDS, mapping()],
    fake,
  );
  let failed: string | undefined = 'running';

  const order = membershipCancellationService.carryOut(ORDER).then((code) => {
    failed = code;
  });
  await first.read;
  await vi.advanceTimersByTimeAsync(19_999);
  const before = failed;
  await vi.advanceTimersByTimeAsync(1);
  await order;

  expect([before, failed]).toStrictEqual(['running', 'StripeConnectionError']);
});
