import type { PreviewSink } from './sinks.js';

/** A subscriber that does not keep up loses its oldest pieces; the preview is never evidence. */
export const PREVIEW_QUEUE_PIECES = 256;

/** Output pieces `from` to `to` (inclusive, counted per attempt from 1) joined as `text` (SP-149). */
export interface PreviewBatch {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

export interface PreviewHub {
  /** The sink the attempt reports model output to. */
  readonly sink: PreviewSink;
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
  queue: { seq: number; text: string }[];
  wake: (() => void) | undefined;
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
      const pieces = subscriber.queue;
      subscriber.queue = [];
      const batch = {
        from: pieces[0]?.seq ?? 0,
        to: pieces.at(-1)?.seq ?? 0,
        text: pieces.map((p) => p.text).join(''),
      };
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

/** In-process delivery of live previews to the inspectors of the same process (development only). */
export function createPreviewHub(): PreviewHub {
  const byAttempt = new Map<string, Set<Subscriber>>();
  const counters = new Map<string, number>();

  const subscribe: PreviewHub['subscribe'] = (attemptId, signal, permit) => {
    const subscriber: Subscriber = { queue: [], wake: undefined };
    const leave = (): void => {
      const subscribers = byAttempt.get(attemptId);
      subscribers?.delete(subscriber);
      if (subscribers?.size === 0) {
        byAttempt.delete(attemptId);
        counters.delete(attemptId);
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

  return {
    sink(attemptId, text) {
      const subscribers = byAttempt.get(attemptId);
      if (subscribers === undefined) {
        return;
      }
      const seq = (counters.get(attemptId) ?? 0) + 1;
      counters.set(attemptId, seq);
      for (const subscriber of subscribers) {
        subscriber.queue.push({ seq, text });
        if (subscriber.queue.length > PREVIEW_QUEUE_PIECES) {
          subscriber.queue.shift();
        }
        subscriber.wake?.();
      }
    },
    subscribe,
  };
}
