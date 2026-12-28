// The fake Stripe behind a real socket of this machine, which the SDK reaches as it reaches
// Stripe. A request can be taken and done, and its answer withheld or sent a byte at a time.
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';
import Stripe from 'stripe';
import { onTestFinished, vi } from 'vitest';
import type { FakeStripe } from './fake-stripe.js';
import { must } from './must.js';
import { watch } from './watch.js';

export type Manner = 'never answers' | 'trickles';

interface Slowed {
  readonly prefix: string;
  readonly manner: Manner;
  readonly taken: (response: ServerResponse) => void;
}

export class SlowStripe {
  private readonly slowed: Slowed[] = [];

  /** The SDK client of `fake` over a socket, with the limits of `createStripeClient`. */
  readonly connect = async (fake: FakeStripe): Promise<Stripe> => {
    const server = createServer((request, response) => {
      this.serve(fake, request, response).catch(() => response.destroy());
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    onTestFinished(() => {
      vi.useRealTimers();
      server.closeAllConnections();
      server.close();
    });
    const address = server.address();
    return new Stripe('sk_test_fake', {
      apiVersion: '2026-12-16.endive',
      host: '127.0.0.1',
      port: typeof address === 'object' ? must(address?.port) : 0,
      protocol: 'http',
      timeout: 20_000,
      maxNetworkRetries: 2,
    });
  };

  /** The next request whose path starts with `prefix` is done, and answered only as `manner` says. */
  slow(prefix: string, manner: Manner = 'never answers') {
    let taken: (response: ServerResponse) => void = () => undefined;
    const response = new Promise<ServerResponse>(
      (resolve) => (taken = resolve),
    );
    this.slowed.push({ prefix, manner, taken });
    return {
      taken: response,
      /** The answer that was withheld, sent at last. */
      answerLate: async (status: number) => {
        const late = await response;
        late.writeHead(status, { 'content-type': 'application/json' });
        late.end(status === 200 ? '{}' : '{"error":{"type":"api_error"}}');
        await sleep(100);
      },
    };
  }

  private async serve(
    fake: FakeStripe,
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const path = request.url ?? '';
    // A wait at the create of a Customer is none at its search.
    const searched = path.split('?')[0]?.endsWith('/search');
    const index = this.slowed.findIndex(
      ({ prefix }) =>
        path.startsWith(prefix) && searched === prefix.endsWith('/search'),
    );
    const [slowed] = index < 0 ? [] : this.slowed.splice(index, 1);
    const body = await text(request);
    const answer = await fake.answer(
      new Request(`http://stripe.test${path}`, {
        method: request.method ?? 'GET',
        headers: {
          'idempotency-key': String(request.headers['idempotency-key'] ?? ''),
        },
        ...(body !== '' && { body }),
      }),
    );
    if (slowed === undefined) {
      response.writeHead(answer.status, { 'content-type': 'application/json' });
      response.end(answer.body);
      return;
    }
    if (slowed.manner === 'trickles') {
      response.writeHead(200, { 'content-type': 'application/json' });
      const drip = setInterval(() => response.write(' '), 10);
      response.on('close', () => {
        clearInterval(drip);
      });
    }
    slowed.taken(response);
  }
}

/**
 * Makes `call`, waits until Stripe has its request, and steps the clock to just before and then
 * to the end of the 10 seconds. `answer` is `still waiting` when the call did not end then.
 */
export async function cutOff<T>(
  taken: Promise<unknown>,
  call: () => Promise<T>,
) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const watched = watch(call());
  await taken;
  await vi.advanceTimersByTimeAsync(9999);
  await sleep(200);
  const before = watched.state();
  await vi.advanceTimersByTimeAsync(1);
  vi.useRealTimers();
  await Promise.race([
    vi.waitUntil(() => watched.state() !== 'waiting', { timeout: 3000 }),
    sleep(3500),
  ]).catch(() => undefined);
  return {
    before,
    after: watched.state(),
    answer: watched.answer(),
  };
}
