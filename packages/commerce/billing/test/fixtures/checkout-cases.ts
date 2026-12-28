// What the cases of the checkout service script and compare: requests, answers and statements.
import type { ExpectedStatement, Statement } from '@offscreen/db/testing';
import type { Operation } from '../../src/checkout/checkout.types.js';
import {
  AT,
  CHECKOUT_REQUEST,
  CUSTOMER,
  inFlight,
  keepsPending,
  lock,
  makeOperation,
  mapping,
  owner,
  projected,
  projectedInvoice,
  moves,
  OPERATION_KEY,
  PRICE,
  RETURN_URL,
  stored,
  synced,
  ticket,
  toOperationRow,
  unended,
  USER,
} from './facts.js';
import { FakeStripe } from './fake-stripe.js';

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const INPUT = { userId: USER, returnUrl: RETURN_URL };
export const OWNED = { 'metadata[storyhand_user_id]': USER };

/** The requests of a checkout as Stripe receives them; `cs_old` is the session of `makeOpen`. */
export const CALL = {
  customer: { method: 'POST', path: '/v1/customers', key: OPERATION_KEY },
  search: {
    method: 'GET',
    path: '/v1/customers/search',
    key: undefined,
  },
  listSubscriptions: {
    method: 'GET',
    path: '/v1/subscriptions',
    key: undefined,
  },
  createSession: {
    method: 'POST',
    path: '/v1/checkout/sessions',
    key: OPERATION_KEY,
  },
  readSubscription: {
    method: 'GET',
    path: '/v1/subscriptions/sub_1',
    key: undefined,
  },
  readSession: {
    method: 'GET',
    path: '/v1/checkout/sessions/cs_old',
    key: undefined,
  },
  createPortal: {
    method: 'POST',
    path: '/v1/billing_portal/sessions',
    key: undefined,
  },
};

/** What the account is answered. */
export const ANSWER = {
  ownCustomer: { kind: 'customer', customerId: CUSTOMER },
  newSession: {
    kind: 'redirect',
    url: 'https://checkout.stripe.test/c/pay/cs_test_1',
  },
  storedSession: { kind: 'redirect', url: 'https://stored.test' },
  readSession: { kind: 'redirect', url: 'https://stripe.test' },
  portal: {
    kind: 'redirect',
    url: 'https://billing.stripe.test/p/session/bps_1',
  },
  subscribed: { kind: 'already_subscribed' },
  retryLater: { kind: 'retry_later' },
  refused: { kind: 'failed', code: 'parameter_invalid_empty' },
};

/** `CHECKOUT_REQUEST` as the form that reaches Stripe. */
export const SENT_CHECKOUT = {
  ...OWNED,
  mode: 'subscription',
  customer: CUSTOMER,
  'line_items[0][price]': PRICE,
  'line_items[0][quantity]': '1',
  client_reference_id: USER,
  success_url: `${RETURN_URL}?checkout=returned`,
  cancel_url: `${RETURN_URL}?checkout=cancelled`,
  'subscription_data[metadata][storyhand_user_id]': USER,
  expires_at: '1797944400',
};

export const LOST_COMMIT = { statement: /^commit/, answer: new Error('lost') };
export const MAPPED = {
  statement: /^insert into "billing_customer".*on conflict do nothing/,
  values: [USER, CUSTOMER],
};
export const SESSION_OPERATION = {
  statement: /^select "id" from "billing_operation" where/,
  answer: [{ id: 'op_old' }],
};
/** The Customer Stripe answered with is mapped. */
export const RECORDING = [MAPPED, mapping(), moves('succeeded', CUSTOMER)];
/** The account's active subscription `sub_1` is synced with its invoice. */
export const SYNCING = [
  { ...owner(), times: 2 },
  projected('sub_1', 'active', USER, 'membership-monthly'),
  projectedInvoice('paid', USER),
];
/** Stripe's list is synced, and then the locked account turns out to have a subscription. */
export const REFUSING = [
  mapping(),
  unended(),
  { ...inFlight(), times: 2 },
  ticket,
  synced,
  lock,
  unended(true),
];
/** A new checkout is made: Stripe is asked first, then the operation is committed and sent. */
export const STARTING = [
  { ...unended(), times: 2 },
  { ...inFlight(), times: 2 },
  ticket,
  synced,
  lock,
  stored(toOperationRow(makeOperation('checkout'))),
  moves('open', 'cs_test_1', ANSWER.newSession.url, '2026-12-22T13:00:00.000Z'),
];
/** A new Customer is made and mapped. */
export const CREATING = [
  { ...mapping(null), times: 2 },
  lock,
  inFlight(),
  stored(toOperationRow(makeOperation('customer'))),
  ...RECORDING,
];

export function makeResuming(
  changes: Parameters<typeof makeOperation>[1] = {},
): ExpectedStatement[] {
  const row = toOperationRow(makeOperation('customer', changes));
  return [mapping(null), lock, inFlight(row)];
}

/** What is read before the checkout operation in flight is settled. */
export function makeInFlight(
  changes: Parameters<typeof makeOperation>[1] = {},
): ExpectedStatement[] {
  const row = toOperationRow(makeOperation('checkout', changes));
  return [mapping(), unended(), inFlight(row)];
}

/** An open operation whose session `cs_old` expires in `leftMs`. */
function makeOpen(leftMs: number): Partial<Operation> {
  return {
    id: 'op_old',
    idempotencyKey: 'key_old',
    state: 'open',
    stripeObjectId: 'cs_old',
    url: 'https://stored.test',
    expiresAt: new Date(AT.getTime() + leftMs),
  };
}

export function makeStripeWithSession(
  session: Readonly<Record<string, unknown>> = {},
): FakeStripe {
  const fake = new FakeStripe();
  fake.sessions.set('cs_old', {
    id: 'cs_old',
    object: 'checkout.session',
    livemode: false,
    customer: CUSTOMER,
    client_reference_id: USER,
    status: 'open',
    subscription: null,
    url: 'https://stripe.test',
    ...session,
  });
  return fake;
}

/** The operation a case stored, with its random id written as `ID`. */
export function toInserted(statements: readonly Statement[]): unknown[] {
  const values =
    statements.find(({ text }) => text.startsWith('insert into'))?.values ?? [];
  return values.map((value) => String(value).replace(String(values[0]), 'ID'));
}

const STORED_AT = '2026-12-22T12:00:00.000Z';

/** A Stripe whose next request to `path` fails. */
export function makeFailing(
  { path }: { readonly path: string },
  fault: Parameters<FakeStripe['fail']>[1],
): FakeStripe {
  const fake = new FakeStripe();
  fake.fail(path, fault);
  return fake;
}

/** A Stripe that already has the account's Customer. */
export function makeStripeWithCustomer(livemode = false): FakeStripe {
  const fake = new FakeStripe();
  fake.customers.set(CUSTOMER, {
    id: CUSTOMER,
    object: 'customer',
    livemode,
    metadata: { storyhand_user_id: USER },
  });
  return fake;
}

/** A Stripe whose new Checkout Sessions are live-mode ones. */
export function makeLive(): FakeStripe {
  const fake = new FakeStripe();
  fake.liveSessions = true;
  return fake;
}

/** A Stripe where the account has an active subscription that Billing does not know. */
export function makeSubscribedStripe(): FakeStripe {
  const fake = new FakeStripe();
  fake.subscription({ customer: CUSTOMER, priceId: PRICE, status: 'active' });
  return fake;
}

export const ASKED_TO_START = [CALL.listSubscriptions, CALL.createSession];
/** The operation in flight is open and its session has just expired. */
export const OPENED = makeOpened(0);
/** The operation in flight has been pending for 25 minutes. */
export const STALE = makeInFlight({
  id: 'op_old',
  idempotencyKey: 'key_old',
  ageMs: 25 * MINUTE_MS,
});
/** Stripe is about to be asked for the account's subscriptions. */
export const LISTING = [mapping(), unended(), inFlight(), ticket];
export const FAILED = moves('failed', 'parameter_invalid_empty');
export const MAY_READ_OPERATION = { ...SESSION_OPERATION, optional: true };
/** The whole row each kind of new operation is stored as. */
export const INSERTED = {
  customer: [
    'ID',
    USER,
    'customer',
    'pending',
    'storyhand-billing-ID',
    '{"customer":{"metadata":{"storyhand_user_id":"user_1"}}}',
    STORED_AT,
    STORED_AT,
  ],
  checkout: [
    'ID',
    USER,
    'checkout',
    'pending',
    'storyhand-billing-ID',
    JSON.stringify({ checkout: CHECKOUT_REQUEST }),
    STORED_AT,
    STORED_AT,
  ],
};

/** Another call maps the account's Customer while this one waits for the lock. */
export function makeLocked(customerId: string): ExpectedStatement[] {
  return [
    mapping(null),
    lock,
    inFlight(),
    { ...mapping(customerId), times: 2 },
  ];
}

/** Another resume of the same operation maps its Customer first. */
export function makeMappedByAnother(customerId: string): ExpectedStatement[] {
  return [...makeResuming(), MAPPED, mapping(customerId), moves('succeeded')];
}

/** A Customer create, and a session create, that was just committed and is sent. */
export const RESUMING = makeResuming();
export const SENDING = makeInFlight();
/** A first checkout of an account that has its Customer. */
export const NEW_CHECKOUT = [mapping(), ...STARTING];

/** The operation in flight is open and its session expires in `leftMs`. */
export function makeOpened(leftMs: number): ExpectedStatement[] {
  return makeInFlight(makeOpen(leftMs));
}

/** The portal's request for the Customer `cus_9`. */
export const SENT_PORTAL = {
  customer: 'cus_9',
  return_url: `${RETURN_URL}?checkout=returned`,
};

export const NOTED = keepsPending('api_error');
export const ABANDONED = moves('abandoned');
/** No operation of Billing made the session, whose subscription is synced. */
export const UNKNOWN = [
  { ...SESSION_OPERATION, answer: [] },
  ticket,
  ...SYNCING,
];

/** A search after a saved server error, whose code each failed search keeps. */
export function makeSearches() {
  const saved = { ageMs: 5 * MINUTE_MS - 1, errorCode: 'api_error' };
  const kept = [...makeResuming(saved), keepsPending('api_error')];
  return [
    {
      result: 'may lag',
      script: makeResuming(saved),
      answer: ANSWER.retryLater,
    },
    {
      result: 'got no answer',
      script: kept,
      fake: makeFailing(CALL.search, 'drop_after_effect'),
      answer: ANSWER.retryLater,
    },
    {
      result: 'is refused',
      script: kept,
      fake: makeFailing(CALL.search, 'invalid_request'),
      answer: ANSWER.refused,
    },
  ];
}

export const REFUSAL_WARNING = [
  { code: 'parameter_invalid_empty' },
  'checkout failed',
];

/** A logger, and each warning it was given. */
export function makeLogger() {
  const warnings: unknown[] = [];
  const warn = (...entry: readonly unknown[]) => void warnings.push(entry);
  return { logger: { warn }, warnings };
}
