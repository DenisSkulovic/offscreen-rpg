import { setTimeout as sleep } from 'node:timers/promises';
import type {
  InspectionEvent,
  PreviewBatch,
} from '@offscreen/story-play/inspection';
import type { InspectionFrame } from '@offscreen/story-play/schemas';

const HEARTBEAT_MS = 15_000;

/** The frames of one developer stream, which ends with `signal`. */
export class DevFrames {
  constructor(
    private readonly owner: string,
    private readonly signal: AbortSignal,
  ) {}

  async *changes(
    events: AsyncIterable<InspectionEvent>,
  ): AsyncGenerator<InspectionFrame> {
    for await (const event of events) {
      yield event.type === 'ready'
        ? { type: 'ready', owner: this.owner, storyId: event.storyId }
        : { type: 'changed' };
    }
  }

  /** A heartbeat frame while the stream is open, so an idle connection is not mistaken for a dead one. */
  async *heartbeats(): AsyncGenerator<InspectionFrame> {
    while (!this.signal.aborted) {
      try {
        await sleep(HEARTBEAT_MS, undefined, { signal: this.signal });
      } catch {
        return;
      }
      yield { type: 'heartbeat' };
    }
  }

  async *previews(
    batches: AsyncIterable<PreviewBatch>,
    attemptId: string,
  ): AsyncGenerator<InspectionFrame> {
    for await (const batch of batches) {
      yield { type: 'preview', attemptId, ...batch };
    }
  }

  async *previewUnavailable(): AsyncGenerator<InspectionFrame> {
    await Promise.resolve();
    yield { type: 'preview-unavailable' };
  }

  /**
   * The first frame of `opening`, which is `ready` (API-40), then the frames of every source in
   * the order they arrive. Closing it closes every source.
   */
  async *interleave(
    opening: AsyncIterable<InspectionFrame>,
    others: readonly AsyncIterable<InspectionFrame>[],
  ): AsyncGenerator<InspectionFrame> {
    const iterators = [opening, ...others].map((source) =>
      source[Symbol.asyncIterator](),
    );
    const pending = new Map<
      number,
      Promise<{ index: number; result: IteratorResult<InspectionFrame> }>
    >();
    const pull = (index: number): void => {
      const iterator = iterators[index];
      if (iterator !== undefined) {
        pending.set(
          index,
          iterator.next().then((result) => ({ index, result })),
        );
      }
    };
    try {
      const first = await iterators[0]?.next();
      if (first === undefined || first.done === true) {
        return;
      }
      yield first.value;
      iterators.forEach((_, index) => {
        pull(index);
      });
      while (pending.size > 0) {
        const { index, result } = await Promise.race(pending.values());
        if (result.done === true) {
          pending.delete(index);
        } else {
          yield result.value;
          pull(index);
        }
      }
    } finally {
      await Promise.allSettled(
        iterators.map(async (iterator) => iterator.return?.()),
      );
    }
  }
}
