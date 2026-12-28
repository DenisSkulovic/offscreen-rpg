// A provider-free stand-in for the few Stripe endpoints Billing calls, in memory. The real SDK
// calls it through its own fetch client option, so requests, form encoding, idempotency
// headers and error mapping are the SDK's own. It keeps Stripe's idempotency semantics:
// the same key with the same body replays the saved response; with another body it is an
// `idempotency_error`. Faults can be injected per path to lose a response after the effect.
import Stripe from 'stripe';

type Json = Record<string, unknown>;

/** The account a fake Customer was created for, from its metadata. */
export function ownerOf(customer: Json): unknown {
  const metadata = customer.metadata;
  return typeof metadata === 'object' && metadata !== null
    ? Reflect.get(metadata, 'storyhand_user_id')
    : undefined;
}
type Fault = 'drop_after_effect' | 'server_error' | 'invalid_request';

export interface FakeSubscription extends Json {
  id: string;
  object: 'subscription';
  customer: string;
  status: string;
  livemode: boolean;
  cancel_at_period_end: boolean;
  cancel_at: number | null;
  ended_at: number | null;
  metadata: Record<string, string>;
  latest_invoice: string | null;
  items: {
    object: 'list';
    data: {
      price: { id: string; product: string };
      current_period_end: number;
    }[];
  };
}

export class FakeStripe {
  readonly customers = new Map<string, Json>();
  readonly sessions = new Map<string, Json>();
  readonly subscriptions = new Map<string, FakeSubscription>();
  readonly invoices = new Map<string, Json>();
  /** The product of each Price that is not on one of its own; `null` is a Price Stripe lacks. */
  readonly prices = new Map<string, string | null>();
  /** The events Stripe could not deliver, oldest first. */
  readonly events: Json[] = [];
  /** Every request as the server received it: method, path, idempotency key. */
  readonly requests: {
    method: string;
    path: string;
    key: string | undefined;
  }[] = [];
  /** The parameters of each request, in the order of `requests`: query or form fields. */
  readonly sent: Record<string, string>[] = [];
  private readonly saved = new Map<
    string,
    { body: string; status: number; response: string }
  >();
  private readonly faults: { prefix: string; fault: Fault; times: number }[] =
    [];
  private readonly held: {
    prefix: string;
    read: () => void;
    released: Promise<void>;
  }[] = [];
  private seq = 0;
  /** Checkout Sessions created from now on are live-mode ones, as a wrong key would make them. */
  liveSessions = false;
  /** The search shows nothing yet, as Stripe's index lags. */
  hidden = false;
  /** Each list of subscriptions is answered with an empty page that says more follow. */
  emptyPages = false;

  /** An SDK client of this stand-in; no retries, so tests see each fault, unless a case asks. */
  client(limits: Stripe.StripeConfig = {}): Stripe {
    return new Stripe('sk_test_fake', {
      apiVersion: '2026-12-16.endive',
      httpClient: Stripe.createFetchHttpClient(async (url, init) => {
        const { status, body, drop } = await this.answer(
          new Request(url, init),
        );
        if (drop === true) {
          throw new TypeError('fetch failed');
        }
        return new Response(body, {
          status,
          headers: {
            'content-type': 'application/json',
            'request-id': `req_${String(this.requests.length)}`,
          },
        });
      }),
      maxNetworkRetries: 0,
      timeout: 2000,
      ...limits,
    });
  }

  /** The next `times` requests whose path starts with `prefix` fail as `fault`. */
  fail(prefix: string, fault: Fault, times = 1): void {
    this.faults.push({ prefix, fault, times });
  }

  /**
   * The next request whose path starts with `prefix` is read now and answered with what was
   * read only once `release` is called. `read` resolves when it has been read.
   */
  hold(prefix: string): { read: Promise<void>; release: () => void } {
    let read: () => void = () => undefined;
    let release: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => (read = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    this.held.push({ prefix, read, released });
    return { read: reading, release };
  }

  /** Customers of the account that Stripe has, as made outside the case. */
  addCustomers(count: number, userId: string): void {
    for (let at = 0; at < count; at += 1) {
      const id = `cus_added_${String(at)}`;
      const metadata = { storyhand_user_id: userId };
      this.customers.set(id, { id, object: 'customer', metadata });
    }
  }

  count(method: string, prefix: string): number {
    return this.requests.filter(
      (r) => r.method === method && r.path.startsWith(prefix),
    ).length;
  }

  productOf(priceId: string): string {
    return this.prices.get(priceId) ?? `prod_of_${priceId}`;
  }

  id(prefix: string): string {
    return `${prefix}_${String(++this.seq)}`;
  }

  /** What a customer completing Checkout does in Stripe: a subscription and its first invoice. */
  completeCheckout(
    sessionId: string,
    input: {
      status?: string;
      invoiceStatus?: string;
      priceId: string;
      metadataUser?: string;
    },
  ): FakeSubscription {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`no session ${sessionId}`);
    }
    const customer = String(session.customer);
    const subscription = this.subscription({
      customer,
      priceId: input.priceId,
      status: input.status ?? 'active',
      metadata: {
        storyhand_user_id:
          input.metadataUser ?? String(session.client_reference_id),
      },
      invoiceStatus: input.invoiceStatus ?? 'paid',
    });
    session.status = 'complete';
    session.subscription = subscription.id;
    return subscription;
  }

  /** A subscription created directly in Stripe (Dashboard, another client) with its invoice. */
  subscription(input: {
    customer: string;
    priceId: string;
    status: string;
    metadata?: Record<string, string>;
    invoiceStatus?: string;
    invoiceMetadata?: Record<string, string>;
    livemode?: boolean;
  }): FakeSubscription {
    const id = this.id('sub');
    const invoice = this.id('in');
    const paid = input.invoiceStatus === 'paid';
    this.invoices.set(invoice, {
      id: invoice,
      object: 'invoice',
      customer: input.customer,
      status: input.invoiceStatus ?? 'paid',
      amount_due: 900,
      amount_paid: paid ? 900 : 0,
      currency: 'eur',
      livemode: input.livemode ?? false,
      metadata: input.invoiceMetadata ?? {},
      parent: {
        type: 'subscription_details',
        subscription_details: { subscription: id },
      },
    });
    const subscription: FakeSubscription = {
      id,
      object: 'subscription',
      customer: input.customer,
      status: input.status,
      livemode: input.livemode ?? false,
      cancel_at_period_end: false,
      cancel_at: null,
      ended_at: null,
      metadata: input.metadata ?? {},
      latest_invoice: invoice,
      items: {
        object: 'list',
        data: [
          {
            price: {
              id: input.priceId,
              product: this.productOf(input.priceId),
            },
            current_period_end: 1_900_000_000,
          },
        ],
      },
    };
    this.subscriptions.set(id, subscription);
    return subscription;
  }

  /** A signed webhook delivery of `type` about `object`, as Stripe would send it. */
  event(
    type: string,
    object: Json,
    secret: string,
    options: { id?: string; livemode?: boolean } = {},
  ): { id: string; body: string; signature: string } {
    const id = options.id ?? this.id('evt');
    const body = JSON.stringify({
      id,
      object: 'event',
      type,
      api_version: '2026-12-16.endive',
      created: Math.floor(Date.now() / 1000),
      livemode: options.livemode ?? false,
      data: { object },
    });
    const signature = this.client().webhooks.generateTestHeaderString({
      payload: body,
      secret,
    });
    return { id, body, signature };
  }

  /** An event whose delivery failed, so Stripe lists it; returns its id. */
  undelivered(type: string, object: Json, id = this.id('evt')): string {
    this.events.push({
      id,
      object: 'event',
      type,
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      data: { object },
    });
    return id;
  }

  /** `count` such events, with the ids `evt_0`, the oldest, and up. */
  undeliveredMany(count: number, type: string, object: Json): void {
    for (let i = 0; i < count; i += 1) {
      this.undelivered(type, object, `evt_${String(i)}`);
    }
  }

  /** Stripe's answer to a request of the SDK. */
  async answer(
    req: Request,
  ): Promise<{ status: number; body: string; drop?: boolean }> {
    const url = new URL(req.url);
    const { method } = req;
    const raw = await req.text();
    const key = req.headers.get('idempotency-key') ?? undefined;
    this.requests.push({ method, path: url.pathname, key });
    this.sent.push(
      Object.fromEntries([...url.searchParams, ...new URLSearchParams(raw)]),
    );
    const fault = this.faults.find(
      (f) =>
        f.times > 0 &&
        url.pathname.startsWith(f.prefix) &&
        // A fault of the create of a Customer is none of its search.
        url.pathname.endsWith('/search') === f.prefix.endsWith('/search'),
    );
    if (fault) {
      fault.times -= 1;
    }
    if (fault?.fault === 'invalid_request') {
      return error(400, 'invalid_request_error', 'parameter_invalid_empty');
    }
    if (method === 'POST' && key !== undefined && key !== '') {
      const prior = this.saved.get(key);
      if (prior) {
        if (prior.body !== raw) {
          return error(400, 'idempotency_error', 'idempotency_key_in_use');
        }
        return {
          status: prior.status,
          body: prior.response,
          drop: fault?.fault === 'drop_after_effect',
        };
      }
    }
    const params = new URLSearchParams(raw);
    // Stripe saves a server error under the key like any other result and replays it.
    const result =
      fault?.fault === 'server_error'
        ? error(500, 'api_error')
        : this.route(method, url, params);
    const held = this.held.findIndex((h) => url.pathname.startsWith(h.prefix));
    if (held >= 0) {
      const [request] = this.held.splice(held, 1);
      request?.read();
      await request?.released;
    }
    if (method === 'POST' && key !== undefined && key !== '') {
      this.saved.set(key, {
        body: raw,
        status: result.status,
        response: result.body,
      });
    }
    return { ...result, drop: fault?.fault === 'drop_after_effect' };
  }

  private route(
    method: string,
    url: URL,
    form: URLSearchParams,
  ): { status: number; body: string } {
    const path = url.pathname;
    const ok = (value: unknown) => ({
      status: 200,
      body: JSON.stringify(value),
    });
    const get = <T>(map: Map<string, T>, id: string) => {
      const value = map.get(id);
      return value !== undefined
        ? ok(value)
        : error(404, 'invalid_request_error', 'resource_missing');
    };
    let m: RegExpMatchArray | null;
    if (method === 'GET' && path === '/v1/events') {
      // Newest first, as Stripe lists them.
      const all = [...this.events].reverse();
      const after = url.searchParams.get('starting_after');
      const from =
        (after ?? '') !== '' ? all.findIndex((e) => e.id === after) + 1 : 0;
      const to = from + Number(url.searchParams.get('limit') ?? 10);
      return ok({
        object: 'list',
        data: all.slice(from, to),
        has_more: to < all.length,
      });
    }
    if (method === 'POST' && path === '/v1/customers') {
      const id = this.id('cus');
      const customer = {
        id,
        object: 'customer',
        livemode: false,
        metadata: {
          storyhand_user_id: form.get('metadata[storyhand_user_id]'),
        },
      };
      this.customers.set(id, customer);
      return ok(customer);
    }
    if (method === 'GET' && path === '/v1/customers/search') {
      const wanted = /metadata\['storyhand_user_id'\]:'(.*)'/.exec(
        url.searchParams.get('query') ?? '',
      )?.[1];
      const data = [...this.customers.values()].filter(
        (c) => !this.hidden && ownerOf(c) === wanted,
      );
      const from = Number(url.searchParams.get('page') ?? 0);
      const to = from + Number(url.searchParams.get('limit') ?? 10);
      return ok({
        object: 'search_result',
        data: data.slice(from, to),
        has_more: to < data.length,
        next_page: to < data.length ? String(to) : null,
      });
    }
    if (method === 'POST' && path === '/v1/checkout/sessions') {
      const id = this.id('cs_test');
      if (Number(form.get('expires_at')) < Date.now() / 1000 + 30 * 60) {
        return error(400, 'invalid_request_error', 'parameter_invalid_integer');
      }
      const session = {
        id,
        object: 'checkout.session',
        livemode: this.liveSessions,
        mode: form.get('mode'),
        customer: form.get('customer'),
        client_reference_id: form.get('client_reference_id'),
        price: form.get('line_items[0][price]'),
        success_url: form.get('success_url'),
        cancel_url: form.get('cancel_url'),
        expires_at: Number(form.get('expires_at')),
        status: 'open',
        subscription: null,
        url: `https://checkout.stripe.test/c/pay/${id}`,
      };
      this.sessions.set(id, session);
      return ok(session);
    }
    if (
      method === 'GET' &&
      (m = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(path)) !== null
    ) {
      return get(this.sessions, m[1] ?? '');
    }
    if (method === 'POST' && path === '/v1/billing_portal/sessions') {
      const id = this.id('bps');
      return ok({
        id,
        object: 'billing_portal.session',
        customer: form.get('customer'),
        return_url: form.get('return_url'),
        url: `https://billing.stripe.test/p/session/${id}`,
      });
    }
    if (
      method === 'GET' &&
      (m = /^\/v1\/subscriptions\/([^/]+)$/.exec(path)) !== null
    ) {
      const subscription = this.subscriptions.get(m[1] ?? '');
      if (!subscription) {
        return error(404, 'invalid_request_error', 'resource_missing');
      }
      return ok(this.expand(subscription, url));
    }
    if (method === 'GET' && path === '/v1/subscriptions') {
      const customer = url.searchParams.get('customer');
      // Newest first, as Stripe lists them.
      const all = [...this.subscriptions.values()]
        .filter((s) => s.customer === customer)
        .reverse();
      const after = url.searchParams.get('starting_after');
      const from =
        (after ?? '') !== '' ? all.findIndex((s) => s.id === after) + 1 : 0;
      const to = from + Number(url.searchParams.get('limit') ?? 10);
      if (this.emptyPages) {
        return ok({ object: 'list', data: [], has_more: true });
      }
      return ok({
        object: 'list',
        data: all.slice(from, to).map((s) => this.expand(s, url)),
        has_more: to < all.length,
      });
    }
    if (
      method === 'GET' &&
      (m = /^\/v1\/invoices\/([^/]+)$/.exec(path)) !== null
    ) {
      return get(this.invoices, m[1] ?? '');
    }
    if (
      method === 'GET' &&
      (m = /^\/v1\/prices\/([^/]+)$/.exec(path)) !== null
    ) {
      const id = m[1] ?? '';
      return this.prices.get(id) === null
        ? error(404, 'invalid_request_error', 'resource_missing')
        : ok({ id, object: 'price', product: this.productOf(id) });
    }
    return error(404, 'invalid_request_error', 'unrecognized_url');
  }

  private expand(subscription: FakeSubscription, url: URL): Json {
    const expand = [...url.searchParams.entries()]
      .filter(([k]) => k.startsWith('expand'))
      .map(([, v]) => v);
    if (
      !expand.some((e) => e.endsWith('latest_invoice')) ||
      subscription.latest_invoice === null
    ) {
      return subscription;
    }
    return {
      ...subscription,
      latest_invoice: this.invoices.get(subscription.latest_invoice) ?? null,
    };
  }
}

function error(
  status: number,
  type: string,
  code?: string,
): { status: number; body: string } {
  return {
    status,
    body: JSON.stringify({
      error: { type, code, message: `fake ${code ?? type}` },
    }),
  };
}

/** An error as the SDK throws it, with the fields a case gives. */
export function makeStripeError(
  fields: Readonly<Record<string, unknown>>,
): Error {
  return Object.assign(new Error('a message with secret details'), {
    type: 'StripeAPIError',
    ...fields,
  });
}
