/** A subscriber that does not keep up loses its oldest pieces; the preview is never evidence. */
export const PREVIEW_QUEUE_PIECES = 256;

/** Output pieces `from` to `to` (inclusive, counted per attempt from 1) joined as `text` (SP-149). */
export interface PreviewBatch {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

export interface PreviewHub {
  /** Offers a batch numbered by the Worker that ran the attempt; its numbers are kept (SP-149). */
  readonly receive: (attemptId: string, batch: PreviewBatch) => void;
  /**
   * The output of one attempt from now on, one string per batch. `permit` is asked before every
   * batch is returned; a refusal or a failure ends the stream.
   */
  subscribe(
    attemptId: string,
    signal: AbortSignal,
    permit: () => Promise<boolean>,
  ): AsyncIterable<PreviewBatch>;
}

interface Subscriber {
  queue: PreviewBatch[];
  wake: (() => void) | undefined;
}

/** One batch holds only consecutive pieces, so its numbers never hide a gap (SP-149). */
function takeConsecutive(queue: PreviewBatch[]) {
  let count = 1;
  while (
    queue[count] !== undefined &&
    queue[count]?.from === (queue[count - 1]?.to ?? 0) + 1
  ) {
    count += 1;
  }
  const taken = queue.slice(0, count);
  const batch: PreviewBatch = {
    from: taken[0]?.from ?? 0,
    to: taken.at(-1)?.to ?? 0,
    text: taken.map((p) => p.text).join(''),
  };
  return { batch, rest: queue.slice(count) };
}

async function* batchesOf(
  subscriber: Subscriber,
  signal: AbortSignal,
  permit: () => Promise<boolean>,
  leave: () => void,
): AsyncGenerator<PreviewBatch> {
  try {
    while (!signal.aborted) {
      if (subscriber.queue.length === 0) {
        await new Promise<void>((resolve) => {
          subscriber.wake = resolve;
          if (signal.aborted) {
            resolve();
          }
        });
        subscriber.wake = undefined;
        continue;
      }
      const { batch, rest } = takeConsecutive(subscriber.queue);
      subscriber.queue = rest;
      if (!(await permit().catch(() => false))) {
        return;
      }
      yield batch;
    }
  } finally {
    signal.removeEventListener('abort', leave);
    leave();
  }
}

/** Delivery of the live previews received by this process to its inspectors (development only). */
export function createPreviewHub(): PreviewHub {
  const byAttempt = new Map<string, Set<Subscriber>>();

  const subscribe: PreviewHub['subscribe'] = (attemptId, signal, permit) => {
    const subscriber: Subscriber = { queue: [], wake: undefined };
    const leave = (): void => {
      const subscribers = byAttempt.get(attemptId);
      subscribers?.delete(subscriber);
      if (subscribers?.size === 0) {
        byAttempt.delete(attemptId);
      }
      subscriber.wake?.();
    };
    let subscribers = byAttempt.get(attemptId);
    if (subscribers === undefined) {
      subscribers = new Set();
      byAttempt.set(attemptId, subscribers);
    }
    subscribers.add(subscriber);
    signal.addEventListener('abort', leave, { once: true });

    return batchesOf(subscriber, signal, permit, leave);
  };

  const receive: PreviewHub['receive'] = (attemptId, batch) => {
    for (const subscriber of byAttempt.get(attemptId) ?? []) {
      subscriber.queue.push(batch);
      if (subscriber.queue.length > PREVIEW_QUEUE_PIECES) {
        subscriber.queue.shift();
      }
      subscriber.wake?.();
    }
  };

  return {
    receive,
    subscribe,
  };
}
