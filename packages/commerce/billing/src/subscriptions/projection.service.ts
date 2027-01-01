import type Stripe from 'stripe';
import type { Db, Executor } from '@offscreen/db';
import { idOf } from '../stripe/stripe-object.rules.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import { toInvoiceRow, toSubscriptionRow } from './projection.mapper.js';
import type {
  CustomerLink,
  InvoiceKey,
  InvoiceRow,
  ProjectionRepository,
  SubscriptionRow,
} from './projection.repository.js';
import {
  hasEnded,
  linkClaim,
  offerPriceError,
  projectionOwner,
} from './projection.rules.js';
import type { OfferAtStripe, ProjectionOwner } from './projection.rules.js';
import type { SyncOutcome } from './projection.types.js';

/** What a Stripe object says about whom it belongs to. */
interface OwnedObject {
  readonly customer: string | { readonly id: string } | null;
  readonly livemode: boolean;
  readonly metadata?: Stripe.Metadata | null;
}

/**
 * Our copy of subscriptions and invoices, read from Stripe by id (BIL-16, BIL-19). A ticket
 * taken before the read orders the writes, so an earlier sync never overwrites a later one (BIL-18).
 */
export class ProjectionService {
  /** The product of the offer's Price, once Stripe has answered with it; it never changes (BIL-159). */
  private offerProductId: string | undefined;

  constructor(
    private readonly db: Db,
    private readonly projections: ProjectionRepository,
    private readonly stripe: BillingStripeClient,
    /** The Price the offer sells now: a checkout sells it, and its product is the membership offer (BIL-51, BIL-93). */
    readonly offerPriceId: string,
    private readonly clock: () => Date,
  ) {}

  async syncSubscription(subscriptionId: string): Promise<SyncOutcome> {
    const ticket = await this.projections.nextTicket(this.db);
    const subscription = await this.stripe.readSubscription(subscriptionId);
    return await this.writeSubscription(subscription, ticket);
  }

  /** Stripe's own word that it has no such subscription: our copy no longer shows it as running (BIL-231). */
  async recordGone(subscriptionId: string): Promise<void> {
    const ticket = await this.projections.nextTicket(this.db);
    await this.projections.markGone(this.db, subscriptionId, ticket);
  }

  /**
   * The invoice's subscription is synced after it (BIL-140). Where that links the Customer, the
   * invoice is then projected (BIL-189).
   */
  async syncInvoice(invoiceId: string): Promise<SyncOutcome> {
    const ticket = await this.projections.nextTicket(this.db);
    const invoice = await this.stripe.readInvoice(invoiceId);
    const outcome = await this.writeInvoice(invoice, ticket);
    const subscriptionId = idOf(
      invoice.parent?.subscription_details?.subscription,
    );
    const unlinked = outcome === 'unmapped_customer';
    if (subscriptionId === null || (outcome !== 'synced' && !unlinked)) {
      return outcome;
    }
    const synced = await this.syncSubscription(subscriptionId);
    return unlinked && synced === 'synced'
      ? await this.writeInvoice(invoice, ticket)
      : synced;
  }

  /** Every subscription of the Customer, as Stripe lists them (BIL-23, BIL-57). */
  async syncCustomer(customerId: string): Promise<void> {
    const ticket = await this.projections.nextTicket(this.db);
    const subscriptions = await this.stripe.listSubscriptions(customerId);
    for (const subscription of subscriptions) {
      await this.writeSubscription(subscription, ticket);
    }
    await this.projections.markCustomerSynced(this.db, customerId);
  }

  /** When the account's Customer was last synced (BIL-108). */
  async findSyncedAt(userId: string): Promise<Date | undefined> {
    return await this.projections.findSyncedAt(this.db, userId);
  }

  /** Read in the caller's transaction when it decides under a lock (BIL-6). */
  async hasUnendedSubscription(db: Executor, userId: string): Promise<boolean> {
    return await this.projections.hasUnendedSubscription(db, userId);
  }

  async listSubscriptions(userId: string): Promise<readonly SubscriptionRow[]> {
    return await this.projections.listSubscriptions(this.db, userId);
  }

  async findInvoice(key: InvoiceKey): Promise<InvoiceRow | undefined> {
    return await this.projections.findInvoice(this.db, key);
  }

  private async writeSubscription(
    subscription: Stripe.Subscription,
    ticket: bigint,
  ): Promise<SyncOutcome> {
    const owner = await this.linkedOwner(subscription);
    if (!('userId' in owner)) {
      return owner.outcome;
    }
    const offer = await this.readOffer(subscription);
    await this.projections.saveSubscription(
      this.db,
      toSubscriptionRow(
        subscription,
        { userId: owner.userId, ticket, syncedAt: this.clock() },
        offer,
      ),
    );
    const invoice = subscription.latest_invoice;
    if (invoice !== null && typeof invoice === 'object') {
      await this.writeInvoice(invoice, ticket);
    }
    return 'synced';
  }

  /** A first payment links the Customer Stripe made for it, before it is projected (BIL-186). */
  private async linkedOwner(
    subscription: Stripe.Subscription,
  ): Promise<ProjectionOwner> {
    const owner = await this.readOwner(subscription);
    if ('userId' in owner || owner.outcome !== 'unmapped_customer') {
      return owner;
    }
    const claim = linkClaim(subscription);
    if (claim === undefined) {
      return owner;
    }
    await this.projections.linkCustomer(this.db, claim);
    if (!hasEnded(subscription)) {
      await this.moveLink(claim);
    }
    return await this.readOwner(subscription);
  }

  /**
   * A payment on another Customer than the linked one takes the link (BIL-192). What Stripe holds of
   * the linked one is synced first, so that a subscription our copy lacks keeps it (BIL-193).
   */
  private async moveLink(claim: CustomerLink): Promise<void> {
    const linked = await this.projections.findCustomerId(this.db, claim.userId);
    if (linked !== undefined && linked !== claim.customerId) {
      await this.syncCustomer(linked);
      await this.projections.moveLink(this.db, claim);
    }
  }

  /** Asks Stripe for the offer's product only for a subscription at another Price (BIL-156, BIL-157). */
  private async readOffer({
    items,
  }: Stripe.Subscription): Promise<OfferAtStripe> {
    const priceId = this.offerPriceId;
    const soldAt = items.data[0]?.price.id;
    if (soldAt === undefined || soldAt === priceId) {
      return { priceId };
    }
    this.offerProductId ??= await this.readOfferProduct();
    return { priceId, productId: this.offerProductId };
  }

  private async readOfferProduct(): Promise<string | undefined> {
    try {
      const price = await this.stripe.readPrice(this.offerPriceId);
      return idOf(price.product) ?? undefined;
    } catch (error) {
      throw offerPriceError(error);
    }
  }

  private async writeInvoice(
    invoice: Stripe.Invoice,
    ticket: bigint,
  ): Promise<SyncOutcome> {
    const owner = await this.readOwner(invoice);
    if (!('userId' in owner)) {
      return owner.outcome;
    }
    await this.projections.saveInvoice(
      this.db,
      toInvoiceRow(invoice, {
        userId: owner.userId,
        ticket,
        syncedAt: this.clock(),
      }),
    );
    return 'synced';
  }

  /** The account a Stripe object belongs to, through Billing's link only (BIL-17). */
  private async readOwner(object: OwnedObject): Promise<ProjectionOwner> {
    const customerId = idOf(object.customer);
    const userId =
      customerId === null
        ? undefined
        : await this.projections.findCustomerOwner(this.db, customerId);
    return projectionOwner(object, userId);
  }
}
