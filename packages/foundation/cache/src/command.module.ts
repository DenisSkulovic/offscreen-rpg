import { CommandClient } from './command.client.js';
import type { RedisClient } from './command.client.js';

/** A command client that is not connected; the host connects it and destroys it. */
export function createRedisClient(
  url: string,
  report: () => undefined,
): RedisClient {
  return new CommandClient(url, report).createDisconnected();
}
