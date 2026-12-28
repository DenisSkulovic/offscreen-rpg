import {
  createRedisClient,
  createSubscriber,
  type RedisClient,
  type RedisReport,
} from '@offscreen/cache';
import type { Logger } from '@offscreen/observability';
import { toNoticeChannel } from '@offscreen/story-play';

type Subscriber = ReturnType<typeof createSubscriber>;
/** Subscribes on the connection; closing the connection ends what it subscribed. */
type Receive = (subscriber: Subscriber) => Promise<unknown>;

/**
 * The story hints and previews over Redis, all best effort (API-74, API-94): content-free hints on the
 * process's client, and preview text on its own user.
 */
export class StoryHintsClient {
  constructor(
    /** The process's client, connected and closed by its owner. */
    private readonly redis: RedisClient,
    private readonly logger: Logger,
  ) {}

  /** Content-free and best effort (SP-180). */
  publishHint(storyId: string): Promise<void> {
    return this.redis.publish(toNoticeChannel(storyId), '1').then(
      () => undefined,
      () => {
        // Readers recover by their next read.
        this.logger.warn('story notice not sent');
      },
    );
  }

  /** The hint subscriber, on its own connection. Without notices readers recover by the recheck. */
  openSubscriber(receive: Receive) {
    const subscriber = createSubscriber(
      this.redis,
      this.toReporter('redis story notices connection'),
    );
    return this.subscribeInBackground(subscriber, receive, {
      failure: 'story notices unavailable',
      close: () => {
        subscriber.close();
      },
    });
  }

  /** Receives previews on a connection of their own; any failure leaves the API running. */
  receivePreviews(url: string, receive: Receive) {
    // Only the template of the subscriber's connection: it never connects, so it reports nothing.
    const client = createRedisClient(url, () => undefined);
    const subscriber = createSubscriber(
      client,
      this.toReporter('redis previews connection'),
    );
    return this.subscribeInBackground(subscriber, receive, {
      failure: 'story previews unavailable',
      close: () => {
        subscriber.close();
        client.destroy();
      },
    });
  }

  /** Neither the start nor the close that is returned waits for Redis (API-96). */
  private subscribeInBackground(
    subscriber: Subscriber,
    receive: Receive,
    end: Readonly<{ failure: string; close: () => void }>,
  ) {
    let closed = false;
    const close = (): void => {
      closed = true;
      end.close();
    };
    subscriber
      .connect()
      .then(() => receive(subscriber))
      .catch(() => {
        if (!closed) {
          this.logger.warn(end.failure);
          close();
        }
      });
    return { close };
  }

  /** One record for each report of a connection (API-105). */
  private toReporter(connection: string) {
    return (report: RedisReport): undefined => {
      const level = report === 'restored' ? 'info' : 'warn';
      this.logger[level]({ report }, connection);
    };
  }
}
