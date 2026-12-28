import type { RedisClient } from './command.client.js';
import { ConnectionReport } from './connection-report.state.js';
import type { RedisReport } from './connection-report.state.js';
import type {
  PatternListener,
  RedisSubscriber,
  SubscriberListener,
} from './subscriber.types.js';

type Deliver = (message: string, channel: string) => void;

/** How the SDK starts and ends one subscription. */
interface Wire {
  readonly open: (on: Deliver) => Promise<unknown>;
  readonly close: (on: Deliver) => Promise<unknown>;
}

/** The one publish-and-subscribe connection of a process, and its listeners. */
export class SubscriberClient implements RedisSubscriber {
  private readonly connection: RedisClient;
  // One entry per subscription, so releasing one never removes another of the same listener.
  private readonly subscriptions = new Set<{
    readonly listener: PatternListener;
  }>();
  private connected = false;

  constructor(client: RedisClient, report: (word: RedisReport) => undefined) {
    // The socket's idle limit stays: the pings of a quiet channel are answered (CA-16, CA-47).
    this.connection = client.duplicate({ commandOptions: {} });
    new ConnectionReport(report).follow(this.connection);
    // The SDK resubscribes itself before `ready`; the first `ready` is the initial connection.
    this.connection.on('ready', () => {
      this.restore();
    });
  }

  async connect(): Promise<void> {
    await this.connection.connect();
  }

  async subscribe(
    channel: string,
    listener: SubscriberListener,
  ): Promise<() => Promise<void>> {
    return await this.register(listener, {
      open: (on) => this.connection.subscribe(channel, on),
      close: (on) => this.connection.unsubscribe(channel, on),
    });
  }

  async subscribePattern(
    pattern: string,
    listener: PatternListener,
  ): Promise<() => Promise<void>> {
    return await this.register(listener, {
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
        this.deliver(listener, undefined, undefined);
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
    let released = false;
    const on: Deliver = (message, channel) => {
      // A release that fails leaves the SDK's subscription, which it restores (CA-14).
      if (!released) {
        this.deliver(listener, message, channel);
      }
    };
    await wire.open(on);
    this.subscriptions.add(subscription);
    return async () => {
      released = true;
      this.subscriptions.delete(subscription);
      await wire.close(on);
    };
  }

  /** One failing listener must not stop the others or reach the shared connection. */
  private deliver(
    listener: PatternListener,
    message: string | undefined,
    channel: string | undefined,
  ): void {
    try {
      listener(message, channel);
    } catch {
      // Discarded: the listener's owner handles its own failures.
    }
  }
}
