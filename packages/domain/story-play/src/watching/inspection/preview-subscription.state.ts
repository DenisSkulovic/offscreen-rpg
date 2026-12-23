import type { PreviewBatch } from './inspection.types.js';
import { appendBounded, takeConsecutive } from './preview.rules.js';

/** One developer's queue of preview batches. */
export class PreviewSubscription {
  private queue: PreviewBatch[] = [];
  private wake: (() => void) | undefined;

  push(batch: PreviewBatch): void {
    appendBounded(this.queue, batch);
    this.wake?.();
  }

  /** Lets a waiting `take` see that its caller left. */
  end(): void {
    this.wake?.();
  }

  /** The next consecutive batch, waiting for one; none once the signal is aborted. */
  async take(signal: AbortSignal): Promise<PreviewBatch | undefined> {
    while (!signal.aborted) {
      const [first, ...following] = this.queue;
      if (first === undefined) {
        await new Promise<void>((resolve) => {
          this.wake = resolve;
        });
        this.wake = undefined;
        continue;
      }
      const { batch, rest } = takeConsecutive(first, following);
      this.queue = rest;
      return batch;
    }
    return undefined;
  }
}
