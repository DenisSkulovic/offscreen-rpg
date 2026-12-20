// A provider-free stand-in for the few Stripe endpoints Billing calls. The real SDK talks
// to it over HTTP (host/port/protocol options), so requests, form encoding, idempotency
// headers and error mapping are the SDK's own. It keeps Stripe's idempotency semantics:
// the same key with the same body replays the saved response; with another body it is an
// `idempotency_error`. Faults can be injected per path to lose a response after the effect.
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import Stripe from 'stripe';

type Json = Record<string, unknown>;

/** The account a fake Customer was created for, from its metadata. */
export function ownerOf(customer: Json): unknown {
  const metadata = customer.metadata;
  return typeof metadata === 'object' && metadata !== null
    ? Reflect.get(metadata, 'storyhand_user_id')
    : undefined;
}
type Fault = 'drop_after_effect' | 'server_error' | 'invalid_request' | 'slow';

export interface FakeSubscription extends Json {
  id: string;
  object: 'subscription';
  customer: string;
  status: string;
  livemode: boolean;
  cancel_at_period_end: boolean;
  ended_at: number | null;
  metadata: Record<string, string>;
  latest_invoice: string | null;
  items: {
    object: 'list';
    data: { price: { id: string }; current_period_end: number }[];
  };
}

export class FakeStripe {
  readonly customers = new Map<string, Json>();
  readonly sessions = new Map<string, Json>();
  readonly subscriptions = new Map<string, FakeSubscription>();
  readonly invoices = new Map<string, Json>();
  /** Every request as the server received it: method, path, idempotency key. */
  readonly requests: {
    method: string;
    path: string;
    key: string | undefined;
  }[] = [];
  private readonly saved = new Map<
    string,
    { body: string; status: number; response: string }
  >();
  private readonly faults: { prefix: string; fault: Fault; times: number }[] =
    [];
  private server: Server | undefined;
  private seq = 0;
  port = 0;

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      void this.handle(req).then(
        ({ status, body, drop }) => {
          if (drop) {
            req.socket.destroy();
            return;
          }
          res.writeHead(status, {
            'content-type': 'application/json',
            'request-id': `req_${String(++this.seq)}`,
          });
          res.end(body);
        },
        () => {
          res.writeHead(500).end('{}');
        },
      );
    });
    await new Promise<void>((resolve) =>
      this.server?.listen(0, '127.0.0.1', resolve),
    );
    const address = this.server.address();
    assert.ok(address !== null && typeof address === 'object');
    this.port = address.port;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) =>
      this.server?.close(() => {
        resolve();
      }),
    );
  }

  /** An SDK client pointed at this server; no retries unless asked, so tests see each fault. */
  client(maxNetworkRetries = 0): Stripe {
    return new Stripe('sk_test_fake', {
      apiVersion: '2026-12-16.endive',
      host: '127.0.0.1',
      port: this.port,
      protocol: 'http',
      maxNetworkRetries,
      timeout: 2000,
    });
  }

  /** The next `times` requests whose path starts with `prefix` fail as `fault`. */
  fail(prefix: string, fault: Fault, times = 1): void {
    this.faults.push({ prefix, fault, times });
  }

  count(method: string, prefix: string): number {
    return this.requests.filter(
      (r) => r.method === method && r.path.startsWith(prefix),
    ).length;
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
      ended_at: null,
      metadata: input.metadata ?? {},
      latest_invoice: invoice,
      items: {
        object: 'list',
        data: [
          { price: { id: input.priceId }, current_period_end: 1_900_000_000 },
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

  private async handle(
    req: IncomingMessage,
  ): Promise<{ status: number; body: string; drop?: boolean }> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method ?? 'GET';
    const raw = await new Promise<string>((resolve) => {
      let data = '';
      req.on('data', (chunk: Buffer) => (data += chunk.toString()));
      req.on('end', () => {
        resolve(data);
      });
    });
    const header = req.headers['idempotency-key'];
    const key = typeof header === 'string' ? header : undefined;
    this.requests.push({ method, path: url.pathname, key });
    const fault = this.faults.find(
      (f) => f.times > 0 && url.pathname.startsWith(f.prefix),
    );
    if (fault) {
      fault.times -= 1;
    }
    if (fault?.fault === 'invalid_request') {
      return error(400, 'invalid_request_error', 'parameter_invalid_empty');
    }
    if (method === 'POST' && key) {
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
    if (fault?.fault === 'slow') {
      // Answer with what was read now, but only after later requests have been answered.
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    if (method === 'POST' && key) {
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
      return value
        ? ok(value)
        : error(404, 'invalid_request_error', 'resource_missing');
    };
    let m: RegExpMatchArray | null;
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
        (c) => ownerOf(c) === wanted,
      );
      return ok({ object: 'search_result', data, has_more: false });
    }
    if (method === 'POST' && path === '/v1/checkout/sessions') {
      const id = this.id('cs_test');
      if (Number(form.get('expires_at')) < Date.now() / 1000 + 30 * 60) {
        return error(400, 'invalid_request_error', 'parameter_invalid_integer');
      }
      const session = {
        id,
        object: 'checkout.session',
        livemode: false,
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
      (m = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(path))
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
    if (method === 'GET' && (m = /^\/v1\/subscriptions\/([^/]+)$/.exec(path))) {
      const subscription = this.subscriptions.get(m[1] ?? '');
      if (!subscription) {
        return error(404, 'invalid_request_error', 'resource_missing');
      }
      return ok(this.expand(subscription, url));
    }
    if (method === 'GET' && path === '/v1/subscriptions') {
      const customer = url.searchParams.get('customer');
      const data = [...this.subscriptions.values()]
        .filter((s) => s.customer === customer)
        .map((s) => this.expand(s, url));
      return ok({ object: 'list', data, has_more: false });
    }
    if (method === 'GET' && (m = /^\/v1\/invoices\/([^/]+)$/.exec(path))) {
      return get(this.invoices, m[1] ?? '');
    }
    return error(404, 'invalid_request_error', 'unrecognized_url');
  }

  private expand(subscription: FakeSubscription, url: URL): Json {
    const expand = [...url.searchParams.entries()]
      .filter(([k]) => k.startsWith('expand'))
      .map(([, v]) => v);
    if (
      !expand.some((e) => e.endsWith('latest_invoice')) ||
      !subscription.latest_invoice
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
