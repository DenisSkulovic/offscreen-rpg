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

/** Every pg client connects without a server, also where a pool asks with a callback. */
export function spyOnPoolConnect(): MockInstance {
  return spyOnConnect((...args: unknown[]) => {
    const [connected] = args;
    if (typeof connected === 'function') {
      process.nextTick(() => {
        Reflect.apply(connected, undefined, [null]);
      });
    }
  });
}

/** How pg's caller asked to hear of a failure: nothing where it takes a promise. */
function listenerOf(args: unknown[]): unknown {
  const [asked] = args;
  if (typeof asked !== 'object' || asked === null) {
    return args.findLast((arg: unknown) => typeof arg === 'function');
  }
  if ('handleError' in asked) {
    return asked.handleError;
  }
  return 'callback' in asked
    ? asked.callback
    : args.findLast((arg: unknown) => typeof arg === 'function');
}

/** Every query of every pg client fails with `failure`, told in the way that the caller asked. */
export function spyOnFailingQuery(failure: Error): MockInstance {
  return spyOnQuery((...args: unknown[]) => {
    const tell = listenerOf(args);
    if (typeof tell !== 'function') {
      return Promise.reject(failure);
    }
    Reflect.apply(tell, args[0], [failure]);
    return undefined;
  });
}
