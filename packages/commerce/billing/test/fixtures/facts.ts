// What the database answers in Billing's unit tests: whole rows of its tables.
import { getTableColumns } from 'drizzle-orm';
import type Stripe from 'stripe';
import type { Table } from 'drizzle-orm';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { billingEvent, billingOperation } from '../../src/db/tables/index.js';
import { CheckoutRepository } from '../../src/checkout/checkout.repository.js';
import { CheckoutService } from '../../src/checkout/checkout.service.js';
import type { Operation } from '../../src/checkout/checkout.types.js';
import { ProjectionRepository } from '../../src/subscriptions/projection.repository.js';
import { ProjectionService } from '../../src/subscriptions/projection.service.js';
import { BillingStripeClient } from '../../src/stripe/stripe.client.js';
import { FakeStripe } from './fake-stripe.js';

export const PRICE = 'price_membership';
export const SECRET = 'whsec_test_secret';
export const RETURN_URL = 'https://storyhand.test/account/billing';
export const USER = 'user_1';
export const CUSTOMER = 'cus_1';

/** The time the services under test read. */
export function clock(): Date {
  return new Date();
}

/**
 * What Billing's services are made of, over scripted facts (each asked once unless it says
 * otherwise) and the fake Stripe. A spec constructs the service it is named after.
 */
export function billing(
  expected: readonly ExpectedStatement[],
  fake = new FakeStripe(),
) {
  const { db, statements } = scriptedDatabase([
    ...expected.map((statement) => ({ times: 1, ...statement })),
    // No case but its own says that an order to end the membership stands.
    { ...lock, optional: true },
    { ...ending(), optional: true },
    // Nor that a sweep finds one to carry out.
    { ...dueOrders(), optional: true },
    { ...orderCount(), optional: true },
  ]);
  const stripe = fake.client();
  const client = new BillingStripeClient(stripe, SECRET);
  const records = new CheckoutRepository();
  const projection = new ProjectionService(
    db,
    new ProjectionRepository(),
    client,
    PRICE,
    clock,
  );
  const checkout = new CheckoutService(
    db,
    records,
    client,
    projection,
    clock,
    undefined,
  );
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
function rowOf(table: Table, values: Row): Row {
  return Object.fromEntries(
    Object.entries(getTableColumns(table)).map(([key, { name }]) => [
      name,
      values[key] ?? null,
    ]),
  );
}

function ago(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export function inMinutes(minutes: number): string {
  return ago(-minutes);
}

const OPERATION_ID = '00000000-0000-4000-8000-000000000001';
export const OPERATION_KEY = `storyhand-billing-${OPERATION_ID}`;

/** An operation in flight, created `age` minutes ago. */
export function operationRow({
  age = 0,
  ...values
}: Row & { readonly age?: number } = {}): Row {
  return rowOf(billingOperation, {
    id: OPERATION_ID,
    userId: USER,
    kind: 'checkout',
    state: 'pending',
    idempotencyKey: OPERATION_KEY,
    request: {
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
}

export function eventRow(values: Row = {}): Row {
  return rowOf(billingEvent, {
    stripeEventId: 'evt_1',
    type: 'customer.subscription.updated',
    objectId: 'sub_1',
    stripeCreatedAt: ago(1),
    receivedAt: ago(1),
    attempts: 1,
    ...values,
  });
}

/** The statements Billing sends, by what each is for. */
export function mapping(
  customerId: string | null = CUSTOMER,
): ExpectedStatement {
  return {
    statement: /^select "stripe_customer_id" from "billing_customer" where/,
    answer: customerId === null ? [] : [{ stripe_customer_id: customerId }],
  };
}

export function owner(userId: string | null = USER): ExpectedStatement {
  return {
    statement: /^select "user_id" from "billing_customer" where/,
    answer: userId === null ? [] : [{ user_id: userId }],
  };
}

export function unended(exists = false): ExpectedStatement {
  return {
    statement: /^select "stripe_subscription_id" from "billing_subscription"/,
    answer: exists ? [{ stripe_subscription_id: 'sub_1' }] : [],
  };
}

export function inFlight(row?: Row): ExpectedStatement {
  return {
    statement: /^select "id", .* from "billing_operation" where/,
    answer: row === undefined ? [] : [row],
  };
}

export const lock = { statement: /pg_advisory_xact_lock/ };
/** Whether the account has an unfinished order to end its membership. */
export function ending(unfinished = false): ExpectedStatement {
  return {
    statement: /^select "id" from "billing_membership_ending" where/,
    answer: unfinished ? [{ id: OPERATION_ID }] : [],
  };
}
/** The unfinished orders a sweep finds, up to the most it takes. */
export function dueOrders(...userIds: readonly string[]): ExpectedStatement {
  return {
    statement: /^select "id", "user_id" from "billing_membership_ending"/,
    answer: userIds.map((userId) => ({ id: OPERATION_ID, user_id: userId })),
  };
}

/** How many orders are unfinished, and how many of them for over an hour. */
export function orderCount(unfinished = 0, overdue = 0): ExpectedStatement {
  return {
    statement: /count\(\*\)/,
    answer: [{ unfinished, overdue }],
  };
}

export const attempted = {
  statement: /^update "billing_membership_ending" set "attempted_at"/,
  answer: [{ id: OPERATION_ID }],
};
export const finished = {
  statement: /^update "billing_membership_ending" set "finished_at"/,
  answer: [{ id: OPERATION_ID }],
};
export const ticket = {
  statement: /nextval/,
  answer: [{ ticket: '7' }],
};
export const synced = {
  statement: /^update "billing_customer" set "synced_at"/,
};
export function stored(row: Row): ExpectedStatement {
  return {
    statement: /^insert into "billing_operation"/,
    answer: [row],
  };
}

/** The operation moves to `state`; `values` are what is recorded with it. */
export function moves(state: string, ...values: unknown[]): ExpectedStatement {
  return {
    statement: /^update "billing_operation" set "state"/,
    values: [state, ...values],
    answer: [{ id: OPERATION_ID }],
  };
}

export function keepsPending(...values: unknown[]): ExpectedStatement {
  return {
    statement:
      /^update "billing_operation" set "error_code" = \$1, "updated_at" = now\(\) where/,
    values,
  };
}

export function projected(...values: unknown[]): ExpectedStatement {
  return {
    statement:
      /^insert into "billing_subscription".*on conflict.*"sync_ticket" < excluded/,
    values,
  };
}

export function projectedInvoice(...values: unknown[]): ExpectedStatement {
  return {
    statement:
      /^insert into "billing_invoice".*on conflict.*"sync_ticket" < excluded/,
    values,
  };
}

/** The time a case with a fixed clock plays at. */
export const AT = new Date('2026-12-22T12:00:00.000Z');

/** The whole request a checkout operation created at `AT` commits. */
export const CHECKOUT_REQUEST = {
  mode: 'subscription' as const,
  customer: CUSTOMER,
  line_items: [{ price: PRICE, quantity: 1 }],
  client_reference_id: USER,
  success_url: `${RETURN_URL}?checkout=returned`,
  cancel_url: `${RETURN_URL}?checkout=cancelled`,
  metadata: { storyhand_user_id: USER },
  subscription_data: { metadata: { storyhand_user_id: USER } },
  expires_at: 1_797_944_400,
} satisfies Stripe.Checkout.SessionCreateParams;

/** A pending operation created and last attempted `ageMs` before `AT`. */
export function makeOperation({
  ageMs = 0,
  ...changes
}: Partial<Operation> & { ageMs?: number } = {}): Operation {
  const createdAt = new Date(AT.getTime() - ageMs);
  return {
    id: OPERATION_ID,
    userId: USER,
    kind: 'checkout',
    state: 'pending',
    idempotencyKey: OPERATION_KEY,
    request: {
      checkout: {
        ...CHECKOUT_REQUEST,
        expires_at: CHECKOUT_REQUEST.expires_at - Math.floor(ageMs / 1000),
      },
    },
    stripeObjectId: null,
    url: null,
    expiresAt: null,
    sessionReadAt: null,
    errorCode: null,
    createdAt,
    updatedAt: createdAt,
    ...changes,
  };
}

/** The operation as the database answers it. */
export function toOperationRow(operation: Operation): Row {
  return rowOf(billingOperation, {
    ...operation,
    expiresAt: operation.expiresAt?.toISOString() ?? null,
    createdAt: operation.createdAt.toISOString(),
    updatedAt: operation.updatedAt.toISOString(),
  });
}

/** Unix seconds, as Stripe counts. */
export const SIGNED_AT = 1_800_000_000;

/** The claim of the event, answered with its row. */
export function makeClaim(
  values: Parameters<typeof eventRow>[0] = {},
): ExpectedStatement {
  return {
    statement: /^update "billing_event" set "claimed_at" = now\(\).*returning/,
    values: ['evt_1'],
    answer: [eventRow(values)],
  };
}

export function makeFinish(outcome: string): ExpectedStatement {
  return {
    statement:
      /^update "billing_event" set "claimed_at" = \$1, "processed_at" = now\(\), "outcome"/,
    values: [outcome],
  };
}

export function makeInsert(
  answer: ExpectedStatement['answer'] = [{ stripe_event_id: 'evt_1' }],
): ExpectedStatement {
  return {
    statement: /^insert into "billing_event".*on conflict do nothing/,
    answer,
  };
}

/** A delivery of `evt_1` as Stripe signs it at `SIGNED_AT`. */
export function makeDelivery({
  livemode = false,
  secret = SECRET,
}: { readonly livemode?: boolean; readonly secret?: string } = {}) {
  const body = JSON.stringify({
    id: 'evt_1',
    object: 'event',
    type: 'customer.subscription.updated',
    created: 1_799_999_000,
    livemode,
    data: { object: { id: 'sub_1', object: 'subscription', status: 'due' } },
  });
  return { body, signature: signBody(body, secret) };
}

export function signBody(payload: string, secret = SECRET): string {
  return new FakeStripe().client().webhooks.generateTestHeaderString({
    payload,
    secret,
    timestamp: SIGNED_AT,
  });
}
