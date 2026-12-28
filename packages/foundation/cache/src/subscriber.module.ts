import type { RedisClient } from './command.client.js';
import type { RedisReport } from './connection-report.state.js';
import { SubscriberClient } from './subscriber.client.js';
import type { RedisSubscriber } from './subscriber.types.js';

/** A subscriber that is not connected; the host connects and closes it (CA-10). */
export function createSubscriber(
  client: RedisClient,
  report: (word: RedisReport) => undefined,
): RedisSubscriber {
  return new SubscriberClient(client, report);
}
