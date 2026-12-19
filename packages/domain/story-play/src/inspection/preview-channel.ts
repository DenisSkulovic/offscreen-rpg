import type { PreviewSink } from './sinks.js';

/** Previews travel on the dedicated preview Redis user, one channel per attempt (SP-181). */
export const PREVIEW_PATTERN = 'preview:*';

const PREVIEW_CHANNEL = /^preview:([^:]+)$/;

/** What the Worker needs of the preview user's client; `@offscreen/cache`'s `RedisClient` fits. */
export interface PreviewPublisher {
  publish(channel: string, message: string): Promise<unknown>;
}

/** What the API needs of the preview user's subscriber; `@offscreen/cache`'s `RedisSubscriber` fits. */
export interface PreviewSource {
  subscribePattern(
    pattern: string,
    listener: (message: string | null, channel: string | null) => void,
  ): Promise<() => Promise<void>>;
}

/** The Worker's sink: each piece of an attempt's model output goes to that attempt's channel. */
export function publishPreviewsTo(publisher: PreviewPublisher): PreviewSink {
  return async (attemptId, text) => {
    await publisher.publish(`preview:${attemptId}`, text);
  };
}

/**
 * Offers every piece received on any attempt's channel to the process's preview hub. After a
 * reconnect (a `null` message) pieces may be lost, which the hub's numbering shows its readers.
 * Resolves once subscribed; returns the release.
 */
export function receivePreviews(
  source: PreviewSource,
  sink: PreviewSink,
): Promise<() => Promise<void>> {
  return source.subscribePattern(PREVIEW_PATTERN, (message, channel) => {
    const attemptId = PREVIEW_CHANNEL.exec(channel ?? '')?.[1];
    if (message !== null && attemptId !== undefined) {
      // A hub that refuses a piece loses only that piece; nothing here is evidence.
      void Promise.resolve(sink(attemptId, message)).catch(() => undefined);
    }
  });
}
