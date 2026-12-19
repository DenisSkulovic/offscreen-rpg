import { z } from 'zod';
import type { PreviewBatch } from './preview-hub.js';
import type { PreviewSink } from './sinks.js';

/** Previews travel on the dedicated preview Redis user, one channel per attempt (SP-181). */
export const PREVIEW_PATTERN = 'preview:*';

const PREVIEW_CHANNEL = /^preview:([^:]+)$/;

/** Attempts the Worker numbers at once; the oldest is forgotten first. */
const NUMBERED_ATTEMPTS = 1000;

const batchSchema = z.object({
  from: z.int().positive(),
  to: z.int().positive(),
  text: z.string(),
});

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

/**
 * The Worker's sink: each piece of an attempt's model output is numbered per attempt from 1 and
 * goes to that attempt's channel as its first and last number and its text (SP-149).
 */
export function publishPreviewsTo(publisher: PreviewPublisher): PreviewSink {
  const counts = new Map<string, number>();
  return async (attemptId, text) => {
    const number = (counts.get(attemptId) ?? 0) + 1;
    counts.delete(attemptId);
    counts.set(attemptId, number);
    if (counts.size > NUMBERED_ATTEMPTS) {
      counts.delete(counts.keys().next().value ?? attemptId);
    }
    const batch: PreviewBatch = { from: number, to: number, text };
    await publisher.publish(`preview:${attemptId}`, JSON.stringify(batch));
  };
}

/**
 * Offers every batch received on any attempt's channel to the process's preview hub, with the
 * numbers it was sent with, so a piece lost on the way shows as a gap. Resolves once subscribed;
 * returns the release.
 */
export function receivePreviews(
  source: PreviewSource,
  receive: (attemptId: string, batch: PreviewBatch) => void,
): Promise<() => Promise<void>> {
  return source.subscribePattern(PREVIEW_PATTERN, (message, channel) => {
    const attemptId = PREVIEW_CHANNEL.exec(channel ?? '')?.[1];
    if (message === null || attemptId === undefined) {
      return;
    }
    try {
      receive(attemptId, batchSchema.parse(JSON.parse(message)));
    } catch {
      // A message that cannot be read is a lost piece, which the numbers show.
    }
  });
}
