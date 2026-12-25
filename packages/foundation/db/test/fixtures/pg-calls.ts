import { Client } from 'pg';
import type { QueryConfig } from 'pg';
import { vi } from 'vitest';
import type { MockInstance } from 'vitest';

/** pg types the callback form of a call last, which returns nothing, so an answer is `unknown`. */
type Answer = (this: Client) => unknown;

function done(): Promise<void> {
  return Promise.resolve();
}

/** Every pg client connects without a server from here to the end of the case. */
export function spyOnConnect(answer: Answer = done): MockInstance {
  return vi.spyOn(Client.prototype, 'connect').mockImplementation(answer);
}

/** Every pg client ends without having connected. */
export function spyOnEnd(answer: Answer = done): MockInstance {
  return vi.spyOn(Client.prototype, 'end').mockImplementation(answer);
}

/** The queries of `client`, or of every pg client, answered by `query`. */
export function spyOnQuery(
  query: (asked: string | QueryConfig, values?: unknown[]) => unknown,
  client: Client = Client.prototype,
): MockInstance {
  return vi.spyOn(client, 'query').mockImplementation(query);
}
