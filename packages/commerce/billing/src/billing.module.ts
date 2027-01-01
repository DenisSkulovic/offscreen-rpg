import Stripe from 'stripe';
import type { Db } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import { CheckoutRepository } from './checkout/checkout.repository.js';
import { CheckoutService } from './checkout/checkout.service.js';
import { MembershipEndingService } from './checkout/membership-ending.service.js';
import type {
  BillingConfig,
  RepairConfig,
} from './configuration/billing-config.rules.js';
import { BillingBrokerClient } from './dispatch/broker.client.js';
import { EndingRepository } from './ending/ending.repository.js';
import { MembershipCancellationService } from './ending/membership-cancellation.service.js';
import { EventDispatchService } from './dispatch/event-dispatch.service.js';
import { EventMessageService } from './events/event-message.service.js';
import { EventRepository } from './events/event.repository.js';
import { StripeEventService } from './events/stripe-event.service.js';
import { SweepService } from './events/sweep.service.js';
import { MembershipService } from './membership/membership.service.js';
import { ProjectionRepository } from './subscriptions/projection.repository.js';
import { ProjectionService } from './subscriptions/projection.service.js';
import { BillingStripeClient } from './stripe/stripe.client.js';

/**
 * The account's operations. One added here that a person waits for and that calls Stripe runs
 * in `BillingStripeClient.withinTimeLimit` (BIL-175).
 */
export interface BillingServices {
  readonly checkout: Pick<CheckoutService, 'startCheckout' | 'openPortal'>;
  readonly stripeEvents: Pick<StripeEventService, 'receiveEvent'>;
  readonly membership: Pick<
    MembershipService,
    'readBilling' | 'refreshAccount'
  >;
}

/** What the application supplies: the database, the SDK client, the settings and its logger, if it has one. */
interface BillingSupplies {
  readonly db: Db;
  readonly stripe: Stripe;
  readonly config: BillingConfig;
  readonly logger: Pick<Logger, 'warn'> | undefined;
}

/** The webhook secret is absent where nothing is received: in the `reconcile` command (BIL-166). */
type PartsSupplies = Omit<BillingSupplies, 'config'> & {
  readonly config: RepairConfig & Partial<BillingConfig>;
};

/** What takes a message of a stored event: the Worker's whole need (BIL-202). */
type BillingEventHandler = Pick<
  EventMessageService,
  'findEventId' | 'settleEvent'
>;

/** What hands stored events over: the API's need beside its services (BIL-199). */
type BillingEventDispatcher = Pick<
  EventDispatchService,
  'dispatchEvent' | 'close'
>;

/** Every service, with the sweep that only the `reconcile` command runs (BIL-126). */
interface BillingParts {
  readonly client: BillingStripeClient;
  readonly checkout: CheckoutService;
  readonly stripeEvents: StripeEventService;
  readonly membership: MembershipService;
  readonly sweep: SweepService;
}

/** Stated explicitly so an SDK upgrade never silently changes the API version (BIL-2). */
const STRIPE_API_VERSION = '2026-12-16.endive';
const MAX_NETWORK_RETRIES = 2;
const TIMEOUT_MS = 20_000;

/** The official SDK client; its retries reuse each request's idempotency key (BIL-41, BIL-42). */
export function createStripeClient(
  config: Pick<BillingConfig, 'secretKey'>,
): Stripe {
  return new Stripe(config.secretKey, {
    apiVersion: STRIPE_API_VERSION,
    maxNetworkRetries: MAX_NETWORK_RETRIES,
    timeout: TIMEOUT_MS,
    appInfo: { name: 'storyhand-billing' },
  });
}

/** Creates every Billing service, the `reconcile` command's sweep included. */
export function createBillingParts({
  db,
  stripe,
  config,
  logger,
}: PartsSupplies): BillingParts {
  // Without a secret the SDK refuses every signature.
  const client = new BillingStripeClient(stripe, config.webhookSecret ?? '');
  const records = new CheckoutRepository();
  const clock = (): Date => new Date();
  const projection = new ProjectionService(
    db,
    new ProjectionRepository(),
    client,
    config.offer.stripePriceId,
    clock,
  );
  const checkout = new CheckoutService(
    db,
    records,
    client,
    projection,
    clock,
    logger,
  );
  const stripeEvents = new StripeEventService(
    db,
    new EventRepository(),
    client,
    projection,
    checkout,
  );
  const membership = new MembershipService(
    projection,
    checkout,
    clock,
    logger,
    client,
  );
  const cancellation = new MembershipCancellationService(
    db,
    new EndingRepository(),
    checkout,
    projection,
    client,
  );
  const sweep = new SweepService(stripeEvents, cancellation, clock);
  return { client, checkout, stripeEvents, membership, sweep };
}

/**
 * Creates what orders the end of a membership. It takes nothing, so an application has it also
 * where billing is not configured (BIL-208).
 */
export function createMembershipEnding(): Pick<
  MembershipEndingService,
  'endMembership'
> {
  return new MembershipEndingService(new CheckoutRepository());
}

/** Creates the services an application works with; the sweep is left to the command (BIL-125, BIL-126). */
export function createBillingServices(
  supplies: BillingSupplies,
): BillingServices {
  const { checkout, stripeEvents, membership } = createBillingParts(supplies);
  return { checkout, stripeEvents, membership };
}

/** Creates what hands stored events to the broker at `url`; it connects in the background. */
export function createBillingEventDispatcher({
  url,
  logger,
}: {
  readonly url: string;
  readonly logger: Pick<Logger, 'warn'> | undefined;
}): BillingEventDispatcher {
  const broker = new BillingBrokerClient();
  broker.open(url);
  return new EventDispatchService(broker, logger);
}

/** Creates the handler of the messages that name a stored event; no webhook secret is needed. */
export function createBillingEventHandler(
  supplies: PartsSupplies,
): BillingEventHandler {
  const { client, stripeEvents } = createBillingParts(supplies);
  return new EventMessageService(stripeEvents, client, supplies.logger);
}
