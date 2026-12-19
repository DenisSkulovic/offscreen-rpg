import type { RedisClient } from './client.js';

/**
 * `message` is the published payload, or `null` after the connection came back: delivery is
 * at-most-once, so the listener re-reads its truth.
 */
export type SubscriberListener = (message: string | null) => void;

/** A pattern listener also receives the channel; both are `null` after the connection came back. */
export type PatternListener = (
  message: string | null,
  channel: string | null,
) => void;

export interface RedisSubscriber {
  connect(): Promise<void>;
  /** Resolves once the server has the subscription; returns its release. Rejects at once when not connected. */
  subscribe(
    channel: string,
    listener: SubscriberListener,
  ): Promise<() => Promise<void>>;
  /** Like `subscribe`, for every channel matching the glob `pattern`. */
  subscribePattern(
    pattern: string,
    listener: PatternListener,
  ): Promise<() => Promise<void>>;
  close(): void;
}

/**
 * One long-lived Pub/Sub connection per process, duplicated from a client built with the
 * subscriber's own ACL user URL. The cache command and socket timeouts do not apply to it: a quiet
 * subscription is healthy, and the inherited ping keeps the socket checked.
 */
export function createSubscriber(
  client: RedisClient,
  report: () => undefined,
): RedisSubscriber {
  const { socketTimeout: _ignored, ...socket } = client.options.socket ?? {};
  const connection = client.duplicate({
    commandOptions: {},
    socket,
  });
  // One entry per subscription, so releasing one never removes another of the same listener.
  const subscriptions = new Set<{ listener: PatternListener }>();
  let connected = false;
  connection.on('error', () => {
    try {
      report();
    } catch {
      // A failing reporter must never escape into the SDK event loop.
    }
  });
  // The SDK resubscribes itself before `ready`; the first `ready` is the initial connection.
  connection.on('ready', () => {
    if (connected) {
      for (const { listener } of [...subscriptions]) {
        deliver(listener, null, null);
      }
    }
    connected = true;
  });
  return {
    async connect() {
      await connection.connect();
    },
    subscribe: (channel, listener) =>
      register(connection, subscriptions, listener, {
        open: (on) => connection.subscribe(channel, on),
        close: (on) => connection.unsubscribe(channel, on),
      }),
    subscribePattern: (pattern, listener) =>
      register(connection, subscriptions, listener, {
        open: (on) => connection.pSubscribe(pattern, on),
        close: (on) => connection.pUnsubscribe(pattern, on),
      }),
    close() {
      subscriptions.clear();
      connection.destroy();
    },
  };
}

/** One failing listener must not stop the others or reach the shared connection. */
function deliver(
  listener: PatternListener,
  message: string | null,
  channel: string | null,
): void {
  try {
    listener(message, channel);
  } catch {
    // Discarded: the listener's owner handles its own failures.
  }
}

interface Wire {
  open(on: (message: string, channel?: string) => void): Promise<unknown>;
  close(on: (message: string, channel?: string) => void): Promise<unknown>;
}

/** Registers one listener; its release removes only that listener. */
async function register(
  connection: { isReady: boolean },
  subscriptions: Set<{ listener: PatternListener }>,
  listener: PatternListener,
  wire: Wire,
): Promise<() => Promise<void>> {
  if (!connection.isReady) {
    throw new Error('Redis subscriber is not connected');
  }
  const subscription = { listener };
  const on = (message: string, channel?: string) => {
    deliver(listener, message, channel ?? null);
  };
  await wire.open(on);
  subscriptions.add(subscription);
  return async () => {
    subscriptions.delete(subscription);
    await wire.close(on);
  };
}
