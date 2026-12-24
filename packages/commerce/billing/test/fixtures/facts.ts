// What the database answers in Billing's unit tests: whole rows of its tables.
import { getTableColumns, type Table } from 'drizzle-orm';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  billingEvent,
  billingOperation,
} from '../../src/db/tables/billing.table.js';
import { CheckoutRepository } from '../../src/checkout/checkout.repository.js';
import { CheckoutService } from '../../src/checkout/checkout.service.js';
import { ProjectionRepository } from '../../src/projection/projection.repository.js';
import { ProjectionService } from '../../src/projection/projection.service.js';
import { BillingStripeClient } from '../../src/stripe/stripe.client.js';
import { FakeStripe } from './fake-stripe.js';

export const PRICE = 'price_membership';
export const SECRET = 'whsec_test_secret';
export const RETURN_URL = 'https://storyhand.test/account/billing';
export const USER = 'user_1';
export const CUSTOMER = 'cus_1';

/**
 * What Billing's services are made of, over scripted facts (each asked once unless it says
 * otherwise) and the fake Stripe. A spec constructs the service it is named after.
 */
export function billing(
  expected: readonly ExpectedStatement[],
  fake = new FakeStripe(),
) {
  const { db, statements } = scriptedDatabase(
    expected.map((statement) => ({ times: 1, ...statement })),
  );
  const stripe = fake.client();
  const client = new BillingStripeClient(stripe, SECRET);
  const records = new CheckoutRepository(db);
  const projection = new ProjectionService(
    new ProjectionRepository(db),
    client,
    PRICE,
  );
  const checkout = new CheckoutService(db, records, client, projection, PRICE);
  return {
    db,
    statements,
    fake,
    stripe,
    client,
    records,
    projection,
    checkout,
  };
}

type Row = Readonly<Record<string, unknown>>;

/** A whole row in the table's column order; a column not given is null. */
const rowOf = (table: Table, values: Row): Row =>
  Object.fromEntries(
    Object.entries(getTableColumns(table)).map(([key, { name }]) => [
      name,
      values[key] ?? null,
    ]),
  );

const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();
export const inMinutes = (minutes: number) => ago(-minutes);

const OPERATION_ID = '00000000-0000-4000-8000-000000000001';
export const OPERATION_KEY = `storyhand-billing-${OPERATION_ID}`;

/** An operation in flight, created `age` minutes ago. */
export const operationRow = (
  kind: 'customer' | 'checkout',
  { age = 0, ...values }: Row & { readonly age?: number } = {},
) =>
  rowOf(billingOperation, {
    id: OPERATION_ID,
    userId: USER,
    kind,
    state: 'pending',
    idempotencyKey: OPERATION_KEY,
    request:
      kind === 'customer'
        ? { customer: { metadata: { storyhand_user_id: USER } } }
        : {
            checkout: {
              mode: 'subscription',
              customer: CUSTOMER,
              client_reference_id: USER,
              line_items: [{ price: PRICE, quantity: 1 }],
              expires_at: Math.floor(Date.now() / 1000) + 3600 - age * 60,
            },
          },
    createdAt: ago(age),
    updatedAt: ago(age),
    ...values,
  });

export const eventRow = (values: Row = {}) =>
  rowOf(billingEvent, {
    stripeEventId: 'evt_1',
    type: 'customer.subscription.updated',
    objectId: 'sub_1',
    stripeCreatedAt: ago(1),
    receivedAt: ago(1),
    attempts: 1,
    ...values,
  });

/** The statements Billing sends, by what each is for. */
export const mapping = (customerId: string | null = CUSTOMER) => ({
  statement: /^select "stripe_customer_id" from "billing_customer" where/,
  answer: customerId === null ? [] : [{ stripe_customer_id: customerId }],
});
export const owner = (userId: string | null = USER) => ({
  statement: /^select "user_id" from "billing_customer" where/,
  answer: userId === null ? [] : [{ user_id: userId }],
});
export const unended = (exists = false) => ({
  statement: /^select "stripe_subscription_id" from "billing_subscription"/,
  answer: exists ? [{ stripe_subscription_id: 'sub_1' }] : [],
});
export const inFlight = (row?: Row) => ({
  statement: /^select "id", .* from "billing_operation" where/,
  answer: row ? [row] : [],
});
export const lock = { statement: /pg_advisory_xact_lock/ };
export const ticket = {
  statement: /nextval/,
  answer: [{ ticket: '7' }],
};
export const synced = {
  statement: /^update "billing_customer" set "synced_at"/,
};
export const stored = (row: Row) => ({
  statement: /^insert into "billing_operation"/,
  answer: [row],
});
/** The operation moves to `state`; `values` are what is recorded with it. */
export const moves = (state: string, ...values: unknown[]) => ({
  statement: /^update "billing_operation" set "state"/,
  values: [state, ...values],
});
export const keepsPending = (...values: unknown[]) => ({
  statement:
    /^update "billing_operation" set "error_code" = \$1, "updated_at" = now\(\) where/,
  values,
});
export const projected = (...values: unknown[]) => ({
  statement:
    /^insert into "billing_subscription".*on conflict.*"sync_ticket" < excluded/,
  values,
});
export const projectedInvoice = (...values: unknown[]) => ({
  statement:
    /^insert into "billing_invoice".*on conflict.*"sync_ticket" < excluded/,
  values,
});
