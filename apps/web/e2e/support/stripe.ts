// Stripe's side of a membership: Billing's own stand-in for its API, and a payment page with one
// button. The browser of a case opens that page under its https address (`fixtures/test.ts`), so a
// person leaves the application's site and comes back to it, as with Stripe.
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { text } from 'node:stream/consumers';
import { loadFrom } from './workspace';

export const MEMBERSHIP_PRICE = 'price_e2e';
/** Where the stand-in says its payment pages are. */
export const PAYMENT_ORIGIN = 'https://checkout.stripe.test';

const BILLING = 'packages/commerce/billing';
const PAYMENT_PAGE = /^\/c\/pay\/(\w+)$/;

interface FakeStripe {
  readonly sessions: ReadonlyMap<string, Record<string, unknown>>;
  completeCheckout(sessionId: string, input: { priceId: string }): unknown;
  answer(request: Request): Promise<{ status: number; body: string }>;
}

async function toRequest(
  incoming: IncomingMessage,
  origin: string,
): Promise<Request> {
  const { method = 'GET', url = '/' } = incoming;
  const key = incoming.headers['idempotency-key'];
  return new Request(new URL(url, origin), {
    method,
    headers: typeof key === 'string' ? { 'idempotency-key': key } : {},
    ...(method === 'POST' && { body: await text(incoming) }),
  });
}

/** Paying completes the checkout and sends the person back, as Stripe's page does. */
function pay(stripe: FakeStripe, sessionId: string): string {
  stripe.completeCheckout(sessionId, { priceId: MEMBERSHIP_PRICE });
  const back = String(stripe.sessions.get(sessionId)?.success_url);
  return `<meta http-equiv="refresh" content="0;url=${back}">`;
}

export async function startStripe(port: number): Promise<Server> {
  const { FakeStripe } = loadFrom<{
    FakeStripe: new () => FakeStripe;
  }>(BILLING, './build/test/fixtures/fake-stripe.js', ['FakeStripe']);
  const origin = `http://127.0.0.1:${String(port)}`;
  const stripe = new FakeStripe();

  const respond = async (
    incoming: IncomingMessage,
    outgoing: ServerResponse,
  ) => {
    const sessionId = PAYMENT_PAGE.exec(incoming.url ?? '')?.[1];
    if (sessionId === undefined) {
      const { status, body } = await stripe.answer(
        await toRequest(incoming, origin),
      );
      outgoing
        .writeHead(status, { 'content-type': 'application/json' })
        .end(body);
    } else {
      outgoing
        .writeHead(200, { 'content-type': 'text/html' })
        .end(
          incoming.method === 'POST'
            ? pay(stripe, sessionId)
            : '<form method="post"><button>Pay</button></form>',
        );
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
