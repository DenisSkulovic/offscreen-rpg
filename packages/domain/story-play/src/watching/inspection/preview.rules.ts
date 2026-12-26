import { z } from 'zod';
import type { PreviewBatch } from './inspection.types.js';

/** A subscriber that does not keep up loses its oldest pieces; the preview is never evidence. */
export const PREVIEW_QUEUE_PIECES = 256;

/** Previews travel on the dedicated preview Redis user, one channel per attempt (SP-181). */
export const PREVIEW_PATTERN = 'preview:*';

const PREVIEW_CHANNEL = /^preview:([^:]+)$/;

const batchSchema = z.object({
  step: z.int().positive(),
  from: z.int().positive(),
  to: z.int().positive(),
  text: z.string(),
});

/** Adds a batch to a queue that holds at most the bound, dropping the oldest. */
export function appendBounded(
  queue: PreviewBatch[],
  batch: PreviewBatch,
): void {
  queue.push(batch);
  if (queue.length > PREVIEW_QUEUE_PIECES) {
    queue.shift();
  }
}

/** One batch holds only consecutive pieces of one step, so its numbers never hide a gap (SP-149). */
export function takeConsecutive(
  first: PreviewBatch,
  following: readonly PreviewBatch[],
) {
  let batch = first;
  let count = 0;
  for (const { step, from, to, text } of following) {
    if (step !== batch.step || from !== batch.to + 1) {
      break;
    }
    batch = { ...batch, to, text: batch.text + text };
    count += 1;
  }
  return { batch, rest: following.slice(count) };
}

/**
 * The attempt and batch a channel message carries; none for a reconnect, another channel or a
 * message that cannot be read, which is a lost piece that the numbers show.
 */
export function readPreviewMessage(
  message: string | undefined,
  channel: string | undefined,
): { attemptId: string; batch: PreviewBatch } | undefined {
  const attemptId = PREVIEW_CHANNEL.exec(channel ?? '')?.[1];
  if (message === undefined || attemptId === undefined) {
    return undefined;
  }
  try {
    return { attemptId, batch: batchSchema.parse(JSON.parse(message)) };
  } catch {
    return undefined;
  }
}
