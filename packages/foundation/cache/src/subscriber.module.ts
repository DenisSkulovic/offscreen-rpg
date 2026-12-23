import type { RedisClient } from './command.client.js';
import { SubscriberClient } from './subscriber.client.js';
import type { RedisSubscriber } from './subscriber.types.js';

export function createSubscriber(
  client: RedisClient,
  report: () => undefined,
): RedisSubscriber {
  return new SubscriberClient(client, report);
}
