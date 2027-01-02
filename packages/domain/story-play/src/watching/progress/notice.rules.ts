/** What a subscriber is told: the story, and nothing else (SP-100). */
interface ChangeNotice {
  readonly storyId: string;
}

/** What a subscription gives: a notice, or at a quiet tick its sign of life (SP-495). */
export type ProgressSignal = ChangeNotice | 'alive';

/** Policy (SP-101, SP-148): how long a stream waits without a change before its quiet tick. */
export const QUIET_TICK_MS = 15_000;

/** Policy (SP-493): how long after a change was told a stream is told of the next one. */
export const NOTICE_PAUSE_MS = 1_000;

/** Policy (SP-494): the time within which every stream is told after a possible gap in notices. */
export const GAP_SPREAD_MS = 5_000;

/** Every story's notice channel (SP-180); the payload is not read. */
export const NOTICE_PATTERN = 'story:*:hint';

/** The channel a story's notice is published on after a commit (SP-180). */
export function toNoticeChannel(storyId: string): string {
  return `story:${storyId}:hint`;
}

/** What Story Play needs of the Redis subscriber; `@offscreen/cache`'s `RedisSubscriber` fits. */
export interface NoticeSource {
  subscribePattern(
    pattern: string,
    listener: (
      message: string | undefined,
      channel: string | undefined,
    ) => void,
  ): Promise<() => Promise<void>>;
}

const NOTICE_CHANNEL = /^story:([^:]+):hint$/;

/** The story a notice channel names, if it is one. */
export function readNoticeStory(
  channel: string | undefined,
): string | undefined {
  return NOTICE_CHANNEL.exec(channel ?? '')?.[1];
}
