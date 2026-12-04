import { createClient } from 'redis';

/**
 * Create a disconnected client with the cache's fixed safety settings: no offline queue, bounded command
 * queue, RESP2, a 100 ms per-command timeout, heartbeat and capped, jittered reconnect backoff.
 * The caller connects it once, checks `isReady` dynamically, and destroys it after draining.
 * `report` runs synchronously on SDK error events, without arguments (no raw message or credential);
 * anything it throws is swallowed.
 */
export function createRedisClient(
  url: string,
  report: () => undefined,
): RedisClient {
  const client = createConfiguredClient(url);
  client.on('error', () => {
    try {
      report();
    } catch {
      // A failing reporter must never escape into the SDK event loop.
    }
  });
  return client;
}

/** The official SDK client type, as configured here (RESP2). Callers use its commands directly. */
export type RedisClient = ReturnType<typeof createConfiguredClient>;

function createConfiguredClient(url: string) {
  return createClient({
    url,
    disableOfflineQueue: true,
    commandsQueueMaxLength: 256,
    RESP: 2,
    commandOptions: { timeout: 100 },
    pingInterval: 10_000,
    socket: {
      connectTimeout: 500,
      socketTimeout: 30_000,
      reconnectStrategy: (retries) =>
        Math.min(50 * 2 ** Math.min(retries, 6), 2000) +
        Math.floor(Math.random() * 200),
    },
  });
}
