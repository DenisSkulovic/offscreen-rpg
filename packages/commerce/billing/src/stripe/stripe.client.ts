import { AsyncLocalStorage } from 'node:async_hooks';
import Stripe from 'stripe';

export interface PortalRequest {
  readonly customer: string;
  readonly returnUrl: string;
}

/** When the calls of one piece of work have to be over, until that work is over itself. */
interface TimeLimit {
  readonly endsAt: number;
  readonly over: AbortController;
}

/**
 * How long a request that a person waits for gives Stripe: the page gives up after 15 seconds,
 * and 10 leave 5 for our database and the network (BIL-175).
 */
export const PERSON_LIMIT_MS = 10_000;

/** Every call Billing makes to Stripe, with the parameters it sends. */
export class BillingStripeClient {
  private readonly limits = new AsyncLocalStorage<TimeLimit>();

  constructor(
    private readonly stripe: Stripe,
    private readonly webhookSecret: string,
  ) {}

  /**
   * The calls that `work` makes end within `ms` from now, or sooner by a limit around this one
   * (BIL-175, BIL-178). Other work, and what `work` leaves running after it, has no limit.
   */
  async withinTimeLimit<T>(ms: number, work: () => Promise<T>): Promise<T> {
    const limit: TimeLimit = {
      endsAt: Math.min(
        this.currentLimit()?.endsAt ?? Infinity,
        performance.now() + ms,
      ),
      over: new AbortController(),
    };
    try {
      return await this.limits.run(limit, work);
    } finally {
      limit.over.abort();
    }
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

  async searchCustomersByUser(
    userId: string,
  ): Promise<Stripe.ApiSearchResult<Stripe.Customer>> {
    const query = `metadata['storyhand_user_id']:'${userId.replaceAll(/['\\]/g, '\\$&')}'`;
    return await this.send(
      async (limited) => await this.stripe.customers.search({ query }, limited),
    );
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

  private currentLimit(): TimeLimit | undefined {
    const limit = this.limits.getStore();
    return limit?.over.signal.aborted === false ? limit : undefined;
  }

  /**
   * One call, as the client is set up, or, under a time limit, sent once with the time that is
   * left (BIL-177). One that is not answered or not sent by then ends as a lost connection does,
   * so its outcome counts as unknown (BIL-61, BIL-176).
   */
  private async send<T>(
    call: (limited: Stripe.RequestOptions) => Promise<T>,
  ): Promise<T> {
    const limit = this.currentLimit();
    if (limit === undefined) {
      return await call({});
    }
    // Whole and above zero, because the SDK takes 0 for its own timeout.
    const timeout = Math.ceil(limit.endsAt - performance.now());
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
