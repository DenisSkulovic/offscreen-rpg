import type Stripe from 'stripe';
import type { Db } from '@offscreen/db';
import { AccountRefreshService } from './account/account-refresh.service.js';
import { AccountViewService } from './account/account-view.service.js';
import { CheckoutCreationService } from './checkout/checkout-creation.service.js';
import { CheckoutSessionService } from './checkout/checkout-session.service.js';
import { CheckoutSettlementService } from './checkout/checkout-settlement.service.js';
import { CheckoutService } from './checkout/checkout.service.js';
import type { BillingConfig } from './configuration/billing-config.rules.js';
import { CustomerRepository } from './customers/customer.repository.js';
import { CustomerService } from './customers/customer.service.js';
import { EventApplicationService } from './events/event-application.service.js';
import { EventProcessingService } from './events/event-processing.service.js';
import { EventReceiptService } from './events/event-receipt.service.js';
import { EventRepository } from './events/event.repository.js';
import { OperationRepository } from './operating/operation.repository.js';
import { OperationService } from './operating/operation.service.js';
import { PortalService } from './portal/portal.service.js';
import { ProjectionSyncService } from './projection/projection-sync.service.js';
import { ProjectionWriteService } from './projection/projection-write.service.js';
import { ProjectionRepository } from './projection/projection.repository.js';
import { OperationRecoveryService } from './reconciling/operation-recovery.service.js';
import { ReconcileService } from './reconciling/reconcile.service.js';
import { BillingStripeClient } from './stripe/stripe.client.js';

/** What the application supplies: the database, the SDK client and the settings. */
interface BillingSupplies {
  readonly db: Db;
  readonly stripe: Stripe;
  readonly config: BillingConfig;
}

/** The account's operations. */
export interface BillingServices {
  readonly checkout: CheckoutService;
  readonly portal: PortalService;
  readonly eventReceipts: EventReceiptService;
  readonly eventProcessing: EventProcessingService;
  readonly accountViews: AccountViewService;
  readonly accountRefresh: AccountRefreshService;
}

/** The rows, the Stripe client and the services that every operation builds on. */
function createRecordKeeping({ db, stripe, config }: BillingSupplies) {
  const client = new BillingStripeClient(stripe);
  const operationRows = new OperationRepository();
  const customerRows = new CustomerRepository();
  const projectionRows = new ProjectionRepository();
  const operations = new OperationService(
    db,
    operationRows,
    customerRows,
    projectionRows,
  );
  const sync = new ProjectionSyncService(
    client,
    new ProjectionWriteService(
      db,
      projectionRows,
      customerRows,
      config.offer.stripePriceId,
    ),
  );
  return {
    client,
    operationRows,
    customerRows,
    projectionRows,
    operations,
    customers: new CustomerService(db, customerRows, operations, client),
    sync,
  };
}

/** Creates every Billing service, the `reconcile` command's sweep included. */
export function createBillingParts(supplies: BillingSupplies) {
  const { db, config } = supplies;
  const { client, operations, customers, sync, ...rows } =
    createRecordKeeping(supplies);
  const eventRows = new EventRepository();
  const checkoutSessions = new CheckoutSessionService(client, operations, sync);
  const settlement = new CheckoutSettlementService(
    client,
    operations,
    checkoutSessions,
  );
  const creation = new CheckoutCreationService(
    sync,
    operations,
    settlement,
    config.offer.stripePriceId,
  );
  const eventProcessing = new EventProcessingService(
    db,
    eventRows,
    new EventApplicationService(client, checkoutSessions, sync),
  );
  const accountViews = new AccountViewService(
    db,
    rows.projectionRows,
    rows.operationRows,
    rows.customerRows,
  );
  return {
    customers,
    checkout: new CheckoutService(customers, operations, creation, settlement),
    checkoutSessions,
    portal: new PortalService(customers, client),
    eventReceipts: new EventReceiptService(
      db,
      eventRows,
      client,
      config.webhookSecret,
    ),
    eventProcessing,
    accountViews,
    accountRefresh: new AccountRefreshService(
      customers,
      sync,
      settlement,
      accountViews,
    ),
    reconciliation: new ReconcileService(
      operations,
      new OperationRecoveryService(customers, settlement, checkoutSessions),
      eventProcessing,
      sync,
    ),
  };
}

/** Creates the services an application works with; the sweep is left to the command (BIL-26). */
export function createBillingServices(
  supplies: BillingSupplies,
): BillingServices {
  const parts = createBillingParts(supplies);
  return {
    checkout: parts.checkout,
    portal: parts.portal,
    eventReceipts: parts.eventReceipts,
    eventProcessing: parts.eventProcessing,
    accountViews: parts.accountViews,
    accountRefresh: parts.accountRefresh,
  };
}
