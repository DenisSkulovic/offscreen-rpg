import { setTimeout as sleep } from 'node:timers/promises';
import type {
  InspectionEvent,
  PreviewBatch,
} from '@offscreen/story-play/renewal/inspection';
import type { InspectionFrame } from '@offscreen/story-play/renewal/schemas';

export const HEARTBEAT_MS = 15_000;

/** A heartbeat frame while the stream is open, so an idle connection is not mistaken for a dead one. */
export async function* heartbeats(
  signal: AbortSignal,
  every = HEARTBEAT_MS,
): AsyncGenerator<InspectionFrame> {
  while (!signal.aborted) {
    try {
      await sleep(every, undefined, { signal });
    } catch {
      return;
    }
    yield { type: 'heartbeat' };
  }
}

/** The frames of several sources in the order they arrive; closing it closes every source. */
export async function* interleave(
  sources: readonly AsyncIterable<InspectionFrame>[],
): AsyncGenerator<InspectionFrame> {
  const iterators = sources.map((source) => source[Symbol.asyncIterator]());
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
  iterators.forEach((_, index) => {
    pull(index);
  });
  try {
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

export async function* single(
  frame: InspectionFrame,
): AsyncGenerator<InspectionFrame> {
  await Promise.resolve();
  yield frame;
}

export async function* frames(
  events: AsyncIterable<InspectionEvent>,
  owner: string,
): AsyncGenerator<InspectionFrame> {
  for await (const event of events) {
    yield event.type === 'ready'
      ? { type: 'ready', owner, storyId: event.storyId }
      : { type: 'changed' };
  }
}

export async function* previewFrames(
  batches: AsyncIterable<PreviewBatch>,
  attemptId: string,
): AsyncGenerator<InspectionFrame> {
  for await (const batch of batches) {
    yield { type: 'preview', attemptId, ...batch };
  }
}
