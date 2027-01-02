import type { ListenerEnd } from '@offscreen/cache';
import type {
  InspectionEvent,
  PreviewBatch,
} from '@offscreen/story-play/inspection';
import type { InspectionFrame } from '@offscreen/story-play/schemas';

/** The frames of one developer stream, whose sources close on `abort`. */
export class DevFrames {
  /** Why the change stream ended, and with it the whole stream (API-139). */
  private why: ListenerEnd | undefined;

  constructor(
    private readonly owner: string,
    private readonly abort: AbortController,
  ) {}

  async *changes(
    events: AsyncIterable<InspectionEvent, ListenerEnd>,
  ): AsyncGenerator<InspectionFrame, undefined> {
    const iterator = events[Symbol.asyncIterator]();
    try {
      let next = await iterator.next();
      while (next.done !== true) {
        yield this.toFrame(next.value);
        next = await iterator.next();
      }
      this.why = next.value;
      this.abort.abort();
    } finally {
      await iterator.return?.();
    }
  }

  /**
   * Each frame only after a look at the session (API-142), and none once the change stream has
   * ended. Says why the stream ends: the change stream's reason, or the look's.
   */
  async *admitted(
    frames: AsyncIterable<InspectionFrame>,
    stillStands: () => Promise<boolean>,
  ): AsyncGenerator<InspectionFrame, ListenerEnd | undefined> {
    for await (const frame of frames) {
      const refused = await this.look(stillStands);
      if (this.why !== undefined) {
        break;
      }
      if (refused !== undefined) {
        // Closing the sources waits on this signal.
        this.abort.abort();
        return refused;
      }
      yield frame;
    }
    return this.why;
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

  private toFrame(event: InspectionEvent): InspectionFrame {
    if (event.type === 'ready') {
      return { type: 'ready', owner: this.owner, storyId: event.storyId };
    }
    return { type: event.type === 'quiet' ? 'heartbeat' : 'changed' };
  }

  private async look(
    stillStands: () => Promise<boolean>,
  ): Promise<ListenerEnd | undefined> {
    try {
      return (await stillStands()) ? undefined : 'refused';
    } catch {
      return 'unanswered';
    }
  }
}
