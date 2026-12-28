import { AsyncLocalStorage } from 'node:async_hooks';
import Stripe from 'stripe';

export interface PortalRequest {
  readonly customer: string;
  readonly returnUrl: string;
}

/**
 * How long a request that a person waits for gives Stripe: the page gives up after 15 seconds,
 * and 10 leave 5 for our database and the network (BIL-175).
 */
export const PERSON_LIMIT_MS = 10_000;

/** Every call Billing makes to Stripe, with the parameters it sends. */
export class BillingStripeClient {
  /** When the calls of the work under way have to be over. */
  private readonly ends = new AsyncLocalStorage<number>();

  constructor(
    private readonly stripe: Stripe,
    private readonly webhookSecret: string,
  ) {}

  /**
   * The calls that `work` makes end within `ms` from now, or sooner by a limit around this one
   * (BIL-175, BIL-178). Work that it starts and does not await would share the limit.
   */
  async withinTimeLimit<T>(ms: number, work: () => Promise<T>): Promise<T> {
    const end = Math.min(
      this.ends.getStore() ?? Infinity,
      performance.now() + ms,
    );
    return await this.ends.run(end, work);
  }

  async createCustomer(
    request: Stripe.CustomerCreateParams,
    idempotencyKey: string,
  ): Promise<Stripe.Customer> {
    return await this.send(
      async (limited) =>
        await this.stripe.customers.create(request, {
          ...limited,
          idempotencyKey,
        }),
    );
  }

  /** Every Customer Stripe's search finds for the account; the search lags a create (BIL-182). */
  async searchCustomersByUser(
    userId: string,
  ): Promise<readonly Stripe.Customer[]> {
    const query = `metadata['storyhand_user_id']:'${userId.replaceAll(/['\\]/g, '\\$&')}'`;
    const customers: Stripe.Customer[] = [];
    let next: string | undefined;
    do {
      const page = await this.send(
        async (limited) =>
          await this.stripe.customers.search(
            { query, limit: 100, ...(next !== undefined && { page: next }) },
            limited,
          ),
      );
      this.assertWholePage(page);
      customers.push(...page.data);
      next = page.has_more ? (page.next_page ?? undefined) : undefined;
    } while (next !== undefined);
    return customers;
  }

  async createCheckoutSession(
    request: Stripe.Checkout.SessionCreateParams,
    idempotencyKey: string,
  ): Promise<Stripe.Checkout.Session> {
    return await this.send(
      async (limited) =>
        await this.stripe.checkout.sessions.create(request, {
          ...limited,
          idempotencyKey,
        }),
    );
  }

  async readCheckoutSession(
    sessionId: string,
  ): Promise<Stripe.Checkout.Session> {
    return await this.send(
      async (limited) =>
        await this.stripe.checkout.sessions.retrieve(sessionId, {}, limited),
    );
  }

  async createPortalSession({
    customer,
    returnUrl,
  }: PortalRequest): Promise<Stripe.BillingPortal.Session> {
    return await this.send(
      async (limited) =>
        await this.stripe.billingPortal.sessions.create(
          { customer, return_url: returnUrl },
          limited,
        ),
    );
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
    return await this.send(
      async (limited) =>
        await this.stripe.events.list(
          {
            delivery_success: false,
            limit: 100,
            ...(after !== undefined && { starting_after: after }),
          },
          limited,
        ),
    );
  }

  async readSubscription(subscriptionId: string): Promise<Stripe.Subscription> {
    return await this.send(
      async (limited) =>
        await this.stripe.subscriptions.retrieve(
          subscriptionId,
          { expand: ['latest_invoice'] },
          limited,
        ),
    );
  }

  /** Every subscription of the Customer, however many answers Stripe spreads them over. */
  async listSubscriptions(
    customer: string,
  ): Promise<readonly Stripe.Subscription[]> {
    const subscriptions: Stripe.Subscription[] = [];
    let after: string | undefined;
    // Page by page, so that each one has only the time that is left (BIL-176).
    do {
      const page = await this.send(
        async (limited) =>
          await this.stripe.subscriptions.list(
            {
              customer,
              status: 'all',
              limit: 20,
              expand: ['data.latest_invoice'],
              ...(after !== undefined && { starting_after: after }),
            },
            limited,
          ),
      );
      this.assertWholePage(page);
      subscriptions.push(...page.data);
      after = page.has_more ? page.data.at(-1)?.id : undefined;
    } while (after !== undefined);
    return subscriptions;
  }

  async readPrice(priceId: string): Promise<Stripe.Price> {
    return await this.send(
      async (limited) =>
        await this.stripe.prices.retrieve(priceId, {}, limited),
    );
  }

  async readInvoice(invoiceId: string): Promise<Stripe.Invoice> {
    return await this.send(
      async (limited) =>
        await this.stripe.invoices.retrieve(invoiceId, {}, limited),
    );
  }

  /** Else a list cut short would count as all of them (BIL-179). */
  private assertWholePage({
    has_more,
    data,
  }: {
    readonly has_more: boolean;
    readonly data: readonly unknown[];
  }): void {
    if (has_more && data.length === 0) {
      throw new Stripe.errors.StripeAPIError({
        message: 'an empty page that says more follow',
      });
    }
  }

  /**
   * One call, as the client is set up, or, under a time limit, sent once with the time that is
   * left (BIL-177). One that is not answered or not sent by then ends as a lost connection does,
   * so its outcome counts as unknown (BIL-61, BIL-176).
   */
  private async send<T>(
    call: (limited: Stripe.RequestOptions) => Promise<T>,
  ): Promise<T> {
    const end = this.ends.getStore();
    if (end === undefined) {
      return await call({});
    }
    // Whole and above zero, because the SDK takes 0 for its own timeout.
    const timeout = Math.ceil(end - performance.now());
    const lost = new Stripe.errors.StripeConnectionError({
      message: 'no answer within the time limit',
    });
    if (timeout <= 0) {
      throw lost;
    }
    let timer: NodeJS.Timeout | undefined;
    // The SDK's timeout is of silence, not of the whole answer.
    const ended = new Promise<never>((_, reject) => {
      timer = setTimeout(reject, timeout, lost);
    });
    try {
      return await Promise.race([
        call({ timeout, maxNetworkRetries: 0 }),
        ended,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}
