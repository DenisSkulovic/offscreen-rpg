import type { RedisClient } from './command.client.js';
import type {
  PatternListener,
  RedisSubscriber,
  SubscriberListener,
} from './subscriber.types.js';

interface Wire {
  open(on: (message: string, channel?: string) => void): Promise<unknown>;
  close(on: (message: string, channel?: string) => void): Promise<unknown>;
}

/**
 * One long-lived Pub/Sub connection per process, duplicated from a client built with the
 * subscriber's own ACL user URL. The cache command and socket timeouts do not apply to it: a quiet
 * subscription is healthy, and the inherited ping keeps the socket checked.
 */
export class SubscriberClient implements RedisSubscriber {
  private readonly connection: RedisClient;
  // One entry per subscription, so releasing one never removes another of the same listener.
  private readonly subscriptions = new Set<{ listener: PatternListener }>();
  private connected = false;

  constructor(client: RedisClient, report: () => undefined) {
    const { socketTimeout: _ignored, ...socket } = client.options.socket ?? {};
    this.connection = client.duplicate({
      commandOptions: {},
      socket,
    });
    this.connection.on('error', () => {
      try {
        report();
      } catch {
        // A failing reporter must never escape into the SDK event loop.
      }
    });
    // The SDK resubscribes itself before `ready`; the first `ready` is the initial connection.
    this.connection.on('ready', () => {
      this.restore();
    });
  }

  async connect(): Promise<void> {
    await this.connection.connect();
  }

  subscribe(
    channel: string,
    listener: SubscriberListener,
  ): Promise<() => Promise<void>> {
    return this.register(listener, {
      open: (on) => this.connection.subscribe(channel, on),
      close: (on) => this.connection.unsubscribe(channel, on),
    });
  }

  subscribePattern(
    pattern: string,
    listener: PatternListener,
  ): Promise<() => Promise<void>> {
    return this.register(listener, {
      open: (on) => this.connection.pSubscribe(pattern, on),
      close: (on) => this.connection.pUnsubscribe(pattern, on),
    });
  }

  close(): void {
    this.subscriptions.clear();
    this.connection.destroy();
  }

  private restore(): void {
    if (this.connected) {
      for (const { listener } of [...this.subscriptions]) {
        this.deliver(listener, null, null);
      }
    }
    this.connected = true;
  }

  /** Registers one listener; its release removes only that listener. */
  private async register(
    listener: PatternListener,
    wire: Wire,
  ): Promise<() => Promise<void>> {
    if (!this.connection.isReady) {
      throw new Error('Redis subscriber is not connected');
    }
    const subscription = { listener };
    const on = (message: string, channel?: string) => {
      this.deliver(listener, message, channel ?? null);
    };
    await wire.open(on);
    this.subscriptions.add(subscription);
    return async () => {
      this.subscriptions.delete(subscription);
      await wire.close(on);
    };
  }

  /** One failing listener must not stop the others or reach the shared connection. */
  private deliver(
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
}
