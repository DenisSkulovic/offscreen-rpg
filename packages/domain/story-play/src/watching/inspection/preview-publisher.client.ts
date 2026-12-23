import type { PreviewBatch, PreviewPublisher } from './inspection.types.js';

/** Attempts the Worker numbers at once; the oldest is forgotten first. */
const NUMBERED_ATTEMPTS = 1000;

/**
 * The Worker's end of the preview channel: each piece of an attempt's model output is numbered per
 * attempt from 1 and goes to that attempt's channel as its first and last number and its text
 * (SP-149).
 */
export class PreviewPublisherClient {
  private readonly counts = new Map<string, number>();

  constructor(private readonly publisher: PreviewPublisher) {}

  async publish(attemptId: string, text: string): Promise<void> {
    const number = (this.counts.get(attemptId) ?? 0) + 1;
    this.counts.delete(attemptId);
    this.counts.set(attemptId, number);
    if (this.counts.size > NUMBERED_ATTEMPTS) {
      this.counts.delete(this.counts.keys().next().value ?? attemptId);
    }
    const batch: PreviewBatch = { from: number, to: number, text };
    await this.publisher.publish(`preview:${attemptId}`, JSON.stringify(batch));
  }
}
