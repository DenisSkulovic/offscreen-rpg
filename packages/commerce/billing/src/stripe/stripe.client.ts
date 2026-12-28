import type Stripe from 'stripe';

export interface PortalRequest {
  readonly customer: string;
  readonly returnUrl: string;
}

/** Every call Billing makes to Stripe, with the parameters it sends. */
export class BillingStripeClient {
  constructor(
    private readonly stripe: Stripe,
    private readonly webhookSecret: string,
  ) {}

  async createCustomer(
    request: Stripe.CustomerCreateParams,
    idempotencyKey: string,
  ): Promise<Stripe.Customer> {
    return await this.stripe.customers.create(request, { idempotencyKey });
  }

  async searchCustomersByUser(
    userId: string,
  ): Promise<Stripe.ApiSearchResult<Stripe.Customer>> {
    return await this.stripe.customers.search({
      query: `metadata['storyhand_user_id']:'${userId.replaceAll(/['\\]/g, '\\$&')}'`,
    });
  }

  async createCheckoutSession(
    request: Stripe.Checkout.SessionCreateParams,
    idempotencyKey: string,
  ): Promise<Stripe.Checkout.Session> {
    return await this.stripe.checkout.sessions.create(request, {
      idempotencyKey,
    });
  }

  async readCheckoutSession(
    sessionId: string,
  ): Promise<Stripe.Checkout.Session> {
    return await this.stripe.checkout.sessions.retrieve(sessionId);
  }

  async createPortalSession({
    customer,
    returnUrl,
  }: PortalRequest): Promise<Stripe.BillingPortal.Session> {
    return await this.stripe.billingPortal.sessions.create({
      customer,
      return_url: returnUrl,
    });
  }

  /** The event of a delivery whose signature matches its exact bytes; throws otherwise (BIL-11, BIL-77). */
  verifyEvent(rawBody: Buffer | string, signature: string): Stripe.Event {
    return this.stripe.webhooks.constructEvent(
      rawBody,
      signature,
      this.webhookSecret,
    );
  }

  /** One page of the events Stripe could not deliver, newest first (BIL-160). */
  async listUndeliveredEvents(
    after: string | undefined,
  ): Promise<Stripe.ApiList<Stripe.Event>> {
    return await this.stripe.events.list({
      delivery_success: false,
      limit: 100,
      ...(after !== undefined && { starting_after: after }),
    });
  }

  async readSubscription(subscriptionId: string): Promise<Stripe.Subscription> {
    return await this.stripe.subscriptions.retrieve(subscriptionId, {
      expand: ['latest_invoice'],
    });
  }

  /** Every subscription of the Customer, however many answers Stripe spreads them over. */
  async listSubscriptions(
    customer: string,
  ): Promise<readonly Stripe.Subscription[]> {
    const subscriptions: Stripe.Subscription[] = [];
    for await (const subscription of this.stripe.subscriptions.list({
      customer,
      status: 'all',
      limit: 20,
      expand: ['data.latest_invoice'],
    })) {
      subscriptions.push(subscription);
    }
    return subscriptions;
  }

  async readPrice(priceId: string): Promise<Stripe.Price> {
    return await this.stripe.prices.retrieve(priceId);
  }

  async readInvoice(invoiceId: string): Promise<Stripe.Invoice> {
    return await this.stripe.invoices.retrieve(invoiceId);
  }
}
