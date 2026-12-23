import type Stripe from 'stripe';

/** Every call Billing makes to Stripe, with the parameters it sends. */
export class BillingStripeClient {
  constructor(
    private readonly stripe: Stripe,
    private readonly webhookSecret: string,
  ) {}

  createCustomer(
    request: Stripe.CustomerCreateParams,
    idempotencyKey: string,
  ): Promise<Stripe.Customer> {
    return this.stripe.customers.create(request, { idempotencyKey });
  }

  searchCustomersByUser(
    userId: string,
  ): Promise<Stripe.ApiSearchResult<Stripe.Customer>> {
    return this.stripe.customers.search({
      query: `metadata['storyhand_user_id']:'${userId.replaceAll(/['\\]/g, '\\$&')}'`,
    });
  }

  createCheckoutSession(
    request: Stripe.Checkout.SessionCreateParams,
    idempotencyKey: string,
  ): Promise<Stripe.Checkout.Session> {
    return this.stripe.checkout.sessions.create(request, { idempotencyKey });
  }

  retrieveCheckoutSession(sessionId: string): Promise<Stripe.Checkout.Session> {
    return this.stripe.checkout.sessions.retrieve(sessionId);
  }

  createPortalSession(
    customer: string,
    returnUrl: string,
  ): Promise<Stripe.BillingPortal.Session> {
    return this.stripe.billingPortal.sessions.create({
      customer,
      return_url: returnUrl,
    });
  }

  /** The event of a delivery whose signature matches its exact bytes; throws otherwise. */
  verifyEvent(rawBody: Buffer | string, signature: string): Stripe.Event {
    return this.stripe.webhooks.constructEvent(
      rawBody,
      signature,
      this.webhookSecret,
    );
  }

  retrieveSubscription(subscriptionId: string): Promise<Stripe.Subscription> {
    return this.stripe.subscriptions.retrieve(subscriptionId, {
      expand: ['latest_invoice'],
    });
  }

  listSubscriptions(
    customer: string,
  ): Promise<Stripe.ApiList<Stripe.Subscription>> {
    return this.stripe.subscriptions.list({
      customer,
      status: 'all',
      limit: 20,
      expand: ['data.latest_invoice'],
    });
  }

  retrieveInvoice(invoiceId: string): Promise<Stripe.Invoice> {
    return this.stripe.invoices.retrieve(invoiceId);
  }
}
