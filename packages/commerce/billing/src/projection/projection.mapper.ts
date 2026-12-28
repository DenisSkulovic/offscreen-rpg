import type Stripe from 'stripe';
import type {
  billingInvoice,
  billingSubscription,
} from '../db/tables/billing.table.js';
import { idOf } from '../stripe/stripe-object.rules.js';
import { subscriptionFacts } from './projection.rules.js';
import type { OfferAtStripe } from './projection.rules.js';

/** The account, ticket and time a projected row is written with (BIL-17, BIL-18). */
export interface Projected {
  readonly userId: string;
  readonly ticket: bigint;
  readonly syncedAt: Date;
}

export function toSubscriptionRow(
  subscription: Stripe.Subscription,
  { userId, ticket, syncedAt }: Projected,
  offer: OfferAtStripe,
): typeof billingSubscription.$inferInsert {
  return {
    ...subscriptionFacts(subscription, offer),
    stripeSubscriptionId: subscription.id,
    userId,
    stripeCustomerId: idOf(subscription.customer) ?? '',
    syncTicket: ticket,
    syncedAt,
  };
}

export function toInvoiceRow(
  invoice: Stripe.Invoice,
  { userId, ticket, syncedAt }: Projected,
): typeof billingInvoice.$inferInsert {
  return {
    stripeInvoiceId: invoice.id,
    stripeSubscriptionId: idOf(
      invoice.parent?.subscription_details?.subscription,
    ),
    userId,
    status: invoice.status,
    amountDue: invoice.amount_due,
    amountPaid: invoice.amount_paid,
    currency: invoice.currency,
    syncTicket: ticket,
    syncedAt,
  };
}
