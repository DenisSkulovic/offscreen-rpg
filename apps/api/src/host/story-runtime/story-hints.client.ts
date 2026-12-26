import {
  createRedisClient,
  createSubscriber,
  type RedisClient,
} from '@offscreen/cache';
import type { Logger } from '@offscreen/observability';
import { toNoticeChannel } from '@offscreen/story-play';

type Subscriber = ReturnType<typeof createSubscriber>;
type Stop = () => Promise<void>;
type Receive = (subscriber: Subscriber) => Promise<Stop>;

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

  /** The hint subscriber, on its own connection; it connects in the background. */
  openSubscriber() {
    const report = (): undefined => {
      this.logger.warn('redis connection error');
    };
    const subscriber = createSubscriber(this.redis, report);
    const connected = subscriber.connect();
    connected.catch(report);
    return {
      /** Without notices readers recover by the recheck. */
      receive: (receive: Receive): Promise<Stop | undefined> =>
        connected
          .then(() => receive(subscriber))
          .catch(() => {
            this.logger.warn('story notices unavailable');
            return undefined;
          }),
      close: () => {
        subscriber.close();
      },
    };
  }

  /** Receives previews on their own connection; any failure leaves the API running. */
  async receivePreviews(
    url: string,
    receive: Receive,
  ): Promise<Stop | undefined> {
    const report = (): undefined => {
      this.logger.warn('preview connection error');
    };
    const client = createRedisClient(url, report);
    try {
      const subscriber = createSubscriber(client, report);
      await subscriber.connect();
      const stop = await receive(subscriber);
      return async () => {
        await stop();
        subscriber.close();
        client.destroy();
      };
    } catch {
      report();
      client.destroy();
      return undefined;
    }
  }
}
