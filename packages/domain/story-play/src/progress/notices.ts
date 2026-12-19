/** The Worker publishes `story:<id>:hint` after a commit (SP-180); the payload is not read. */
export const NOTICE_PATTERN = 'story:*:hint';

/** What Story Play needs of the Redis subscriber; `@offscreen/cache`'s `RedisSubscriber` fits. */
export interface NoticeSource {
  subscribePattern(
    pattern: string,
    listener: (message: string | null, channel: string | null) => void,
  ): Promise<() => Promise<void>>;
}

const NOTICE_CHANNEL = /^story:([^:]+):hint$/;

/**
 * Announces each incoming notice to this process's subscribers. After the connection came back
 * (a `null` message) notices may have been missed, so every open subscription is told.
 * Resolves once the source has the subscription; returns its release.
 */
export function receiveNotices(
  source: NoticeSource,
  announce: (storyId: string) => void,
  announceAll: () => void,
): Promise<() => Promise<void>> {
  return source.subscribePattern(NOTICE_PATTERN, (message, channel) => {
    if (message === null) {
      announceAll();
      return;
    }
    const storyId = NOTICE_CHANNEL.exec(channel ?? '')?.[1];
    if (storyId !== undefined) {
      announce(storyId);
    }
  });
}
