import { Client, type QueryConfig } from 'pg';
import { vi } from 'vitest';

/** pg types the callback form of a call last, which returns nothing, so an answer is `unknown`. */
type Answer = (this: Client) => unknown;

const done: Answer = () => Promise.resolve();

/** Every pg client connects without a server from here to the end of the case. */
export const spyOnConnect = (answer = done) =>
  vi.spyOn(Client.prototype, 'connect').mockImplementation(answer);

/** Every pg client ends without having connected. */
export const spyOnEnd = (answer = done) =>
  vi.spyOn(Client.prototype, 'end').mockImplementation(answer);

/** The queries of `client`, or of every pg client, answered by `query`. */
export const spyOnQuery = (
  query: (asked: string | QueryConfig, values?: unknown[]) => unknown,
  client = Client.prototype,
) => vi.spyOn(client, 'query').mockImplementation(query);
