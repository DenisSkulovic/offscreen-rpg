import type { PreviewSink } from './sinks.js';

/** A subscriber that does not keep up loses its oldest pieces; the preview is never evidence. */
export const PREVIEW_QUEUE_PIECES = 256;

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
  ): AsyncIterable<string>;
}

interface Subscriber {
  queue: string[];
  wake: (() => void) | undefined;
}

/** In-process delivery of live previews to the inspectors of the same process (development only). */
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

    async function* batches(): AsyncGenerator<string> {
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
          const batch = subscriber.queue.join('');
          subscriber.queue = [];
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
    return batches();
  };

  return {
    sink(attemptId, text) {
      for (const subscriber of byAttempt.get(attemptId) ?? []) {
        subscriber.queue.push(text);
        if (subscriber.queue.length > PREVIEW_QUEUE_PIECES) {
          subscriber.queue.shift();
        }
        subscriber.wake?.();
      }
    },
    subscribe,
  };
}
