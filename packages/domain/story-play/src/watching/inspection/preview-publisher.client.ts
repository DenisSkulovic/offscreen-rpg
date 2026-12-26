import type { PreviewBatch, PreviewPublisher } from './inspection.types.js';

/**
 * The Worker's end of the preview channel: the pieces of one try of a model step are numbered from
 * 1, and each goes to its attempt's channel as its step, its first and last number and its text
 * (SP-251, SP-252).
 */
export class PreviewPublisherClient {
  constructor(private readonly publisher: PreviewPublisher) {}

  openStep(attemptId: string, step: number): (text: string) => Promise<void> {
    let number = 0;
    return async (text) => {
      number += 1;
      const batch: PreviewBatch = { step, from: number, to: number, text };
      await this.publisher.publish(
        `preview:${attemptId}`,
        JSON.stringify(batch),
      );
    };
  }
}
