// The management interface of a real broker, as one user of it: what a test sends and takes.
import assert from 'node:assert/strict';
import { z } from 'zod';

export interface Answer {
  readonly status: number;
  readonly body: string;
}

const Taken = z.array(
  z.object({ payload: z.string(), redelivered: z.boolean() }),
);

export type Taken = z.infer<typeof Taken>[number];

/** What `get` does with the message it took. */
export type Settle =
  'ack_requeue_false' | 'reject_requeue_true' | 'reject_requeue_false';

export class Management {
  private readonly base: string;
  private readonly user: string;
  private readonly password: string;
  readonly vhost: string;

  constructor(base: string, user: string, password: string, vhost: string) {
    this.base = base;
    this.user = user;
    this.password = password;
    this.vhost = vhost;
  }

  as(user: string, password = this.password): Management {
    return new Management(this.base, user, password, this.vhost);
  }

  async call(method: string, path: string, body?: unknown): Promise<Answer> {
    const response = await fetch(`${this.base}/api/${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${this.user}:${this.password}`).toString('base64')}`,
        'content-type': 'application/json',
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.text() };
  }

  /** A persistent message, as a sender of payment events publishes it. */
  publish(
    exchange = 'billing.events',
    key = 'stripe.event.received',
    payload = '{"eventId":"evt_1"}',
  ): Promise<Answer> {
    return this.call('POST', `exchanges/${this.vhost}/${exchange}/publish`, {
      routing_key: key,
      payload,
      payload_encoding: 'string',
      properties: { delivery_mode: 2 },
    });
  }

  get(queue: string, ackmode: Settle): Promise<Answer> {
    return this.call('POST', `queues/${this.vhost}/${queue}/get`, {
      count: 1,
      ackmode,
      encoding: 'auto',
    });
  }

  /** The messages that one `get` takes: none, or one. */
  async take(queue: string, ackmode: Settle): Promise<Taken[]> {
    const answer = await this.get(queue, ackmode);
    assert.equal(answer.status, 200, answer.body);
    return Taken.parse(JSON.parse(answer.body));
  }

  /** Takes from a queue that a dead letter is on its way to. */
  async arrival(queue: string): Promise<Taken[]> {
    for (let tries = 0; tries < 50; tries += 1) {
      const taken = await this.take(queue, 'ack_requeue_false');
      if (taken.length > 0) {
        return taken;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return [];
  }
}
