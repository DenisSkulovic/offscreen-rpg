import Stripe from 'stripe';
import type { Db } from '@offscreen/db';
import { CheckoutRepository } from './checkout/checkout.repository.js';
import { CheckoutService } from './checkout/checkout.service.js';
import type { BillingConfig } from './configuration/billing-config.rules.js';
import { EventRepository } from './events/event.repository.js';
import { StripeEventService } from './events/stripe-event.service.js';
import { MembershipService } from './membership/membership.service.js';
import { ProjectionRepository } from './projection/projection.repository.js';
import { ProjectionService } from './projection/projection.service.js';
import { BillingStripeClient } from './stripe/stripe.client.js';

/** Stated explicitly so an SDK upgrade never silently changes the API version (BIL-2). */
const STRIPE_API_VERSION = '2026-12-16.endive';

/** The official SDK client; its retries reuse each request's idempotency key. */
export function createStripeClient(config: BillingConfig): Stripe {
  return new Stripe(config.secretKey, {
    apiVersion: STRIPE_API_VERSION,
    maxNetworkRetries: 2,
    timeout: 20_000,
    appInfo: { name: 'storyhand-billing' },
  });
}

/** What the application supplies: the database, the SDK client and the settings. */
interface BillingSupplies {
  readonly db: Db;
  readonly stripe: Stripe;
  readonly config: BillingConfig;
}

/** The account's operations. */
export interface BillingServices {
  readonly checkout: Pick<CheckoutService, 'startCheckout' | 'openPortal'>;
  readonly stripeEvents: Pick<
    StripeEventService,
    'receiveEvent' | 'processEvent'
  >;
  readonly membership: Pick<
    MembershipService,
    'readBilling' | 'refreshAccount'
  >;
}

/** Creates every Billing service, the `reconcile` command's sweep included. */
export function createBillingParts({ db, stripe, config }: BillingSupplies) {
  const client = new BillingStripeClient(stripe, config.webhookSecret);
  const records = new CheckoutRepository(db);
  const projection = new ProjectionService(
    new ProjectionRepository(db),
    client,
    config.offer.stripePriceId,
  );
  const checkout = new CheckoutService(
    db,
    records,
    client,
    projection,
    config.offer.stripePriceId,
  );
  const stripeEvents = new StripeEventService(
    new EventRepository(db),
    client,
    projection,
    checkout,
  );
  const membership = new MembershipService(
    records,
    projection,
    checkout,
    stripeEvents,
  );
  return { checkout, stripeEvents, membership };
}

/** Creates the services an application works with; the sweep is left to the command (BIL-26). */
export function createBillingServices(
  supplies: BillingSupplies,
): BillingServices {
  return createBillingParts(supplies);
}
