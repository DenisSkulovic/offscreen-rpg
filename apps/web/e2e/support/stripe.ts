// Stripe's side of a membership: Billing's own stand-in for its API, the pages a person visits there,
// each with a button or two, and the signed notices it sends. The browser of a case opens the pages
// under their https addresses (`fixtures/test.ts`), so a person leaves the application's site and comes
// back to it, as with Stripe.
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { text } from 'node:stream/consumers';
import { z } from 'zod';
import { loadFrom } from './workspace';

export const MEMBERSHIP_PRICE = 'price_e2e';
export const WEBHOOK_SECRET = 'whsec_e2e';
/** Where the stand-in says its payment and management pages are. */
export const PAYMENT_ORIGINS = [
  'https://checkout.stripe.test',
  'https://billing.stripe.test',
];

const BILLING = 'packages/commerce/billing';

type StripeObject = Record<string, unknown>;

interface Subscription extends StripeObject {
  status: string;
  cancel_at_period_end: boolean;
}

interface FakeStripe {
  readonly customers: ReadonlyMap<string, StripeObject>;
  readonly sessions: ReadonlyMap<string, StripeObject>;
  readonly subscriptions: ReadonlyMap<string, Subscription>;
  completeCheckout(sessionId: string, input: { priceId: string }): Subscription;
  answer(request: Request): Promise<{ status: number; body: string }>;
  event(
    type: string,
    object: StripeObject,
    secret: string,
  ): { body: string; signature: string };
}

interface BillingFixture {
  readonly FakeStripe: new () => FakeStripe;
  readonly ownerOf: (customer: StripeObject) => unknown;
}

const portalSchema = z.object({
  object: z.literal('billing_portal.session'),
  id: z.string(),
  customer: z.string(),
  return_url: z.string(),
});

const link = (address: unknown) => `<a href="${String(address)}">Back</a>`;
const form = (button: string) =>
  `<form method="post"><button>${button}</button></form>`;

/** What Stripe does, and what it shows and tells while doing it. */
class StripeStandIn {
  private readonly stripe: FakeStripe;
  /** The management pages opened, by their id. */
  private readonly portals = new Map<string, z.infer<typeof portalSchema>>();

  constructor(
    private readonly fixture: BillingFixture,
    private readonly origin: string,
    private readonly webhook: string,
  ) {
    this.stripe = new fixture.FakeStripe();
  }

  /** The page or act at the address, as HTML; nothing when it is a request of the API's SDK. */
  async visit(method: string, path: string): Promise<string | undefined> {
    const [, place, id = ''] =
      /^\/(c\/pay|p\/session|e2e\/failed-renewal)\/([\w-]+)$/.exec(path) ?? [];
    switch (place) {
      case 'c/pay':
        return method === 'POST' ? this.pay(id) : this.showCheckout(id);
      case 'p/session':
        return method === 'POST' ? this.cancel(id) : this.showPortal(id);
      case 'e2e/failed-renewal':
        return this.failRenewal(id);
      case undefined:
      default:
        return undefined;
    }
  }

  /** The answer of Stripe's API. */
  async answer(incoming: IncomingMessage) {
    const { method = 'GET', url = '/' } = incoming;
    const key = incoming.headers['idempotency-key'];
    const answer = await this.stripe.answer(
      new Request(new URL(url, this.origin), {
        method,
        headers: typeof key === 'string' ? { 'idempotency-key': key } : {},
        ...(method === 'POST' && { body: await text(incoming) }),
      }),
    );
    const portal = portalSchema.safeParse(JSON.parse(answer.body));
    if (portal.success) {
      this.portals.set(portal.data.id, portal.data);
    }
    return answer;
  }

  private showCheckout(id: string): string {
    return `${form('Pay')}${link(this.stripe.sessions.get(id)?.cancel_url)}`;
  }

  /** Paying completes the checkout and sends the person back, who is there before any notice is. */
  private pay(id: string): string {
    this.stripe.completeCheckout(id, { priceId: MEMBERSHIP_PRICE });
    const back = String(this.stripe.sessions.get(id)?.success_url);
    return `<meta http-equiv="refresh" content="0;url=${back}">`;
  }

  private showPortal(id: string): string {
    return `${form('Cancel membership')}${link(this.portals.get(id)?.return_url)}`;
  }

  /** The membership ends with its period; the person is still on Stripe's page. */
  private async cancel(id: string): Promise<string> {
    const subscription = this.subscriptionOf(this.portals.get(id)?.customer);
    subscription.cancel_at_period_end = true;
    await this.notify('customer.subscription.updated', subscription);
    return link(this.portals.get(id)?.return_url);
  }

  private async failRenewal(userId: string): Promise<string> {
    const customer = [...this.stripe.customers.values()].find(
      (candidate) => this.fixture.ownerOf(candidate) === userId,
    );
    const subscription = this.subscriptionOf(customer?.id);
    subscription.status = 'past_due';
    await this.notify('customer.subscription.updated', subscription);
    return '';
  }

  private subscriptionOf(customer: unknown): Subscription {
    const found = [...this.stripe.subscriptions.values()].find(
      (candidate) => candidate.customer === customer,
    );
    if (!found) {
      throw new Error(`no subscription of ${String(customer)}`);
    }
    return found;
  }

  private async notify(type: string, object: StripeObject): Promise<void> {
    const { body, signature } = this.stripe.event(type, object, WEBHOOK_SECRET);
    const answer = await fetch(this.webhook, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': signature,
      },
      body,
    });
    if (!answer.ok) {
      throw new Error(`the notice was refused: ${String(answer.status)}`);
    }
  }
}

export async function startStripe(
  port: number,
  apiOrigin: string,
): Promise<Server> {
  const fixture = await loadFrom<BillingFixture>(
    BILLING,
    './build/test/fixtures/fake-stripe.js',
    ['FakeStripe', 'ownerOf'],
  );
  const stripe = new StripeStandIn(
    fixture,
    `http://127.0.0.1:${String(port)}`,
    `${apiOrigin}/api/billing/webhook`,
  );

  const respond = async (
    incoming: IncomingMessage,
    outgoing: ServerResponse,
  ) => {
    const { method = 'GET', url = '/' } = incoming;
    const page = await stripe.visit(method, url);
    if (page === undefined) {
      const { status, body } = await stripe.answer(incoming);
      outgoing
        .writeHead(status, { 'content-type': 'application/json' })
        .end(body);
    } else {
      outgoing.writeHead(200, { 'content-type': 'text/html' }).end(page);
    }
  };
  const server = createServer((incoming, outgoing) => {
    respond(incoming, outgoing).catch(() => outgoing.destroy());
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', done);
  });
  return server;
}
