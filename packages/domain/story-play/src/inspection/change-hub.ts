/** Delivery of "this story changed" hints to the development event streams of this process. */
export interface ChangeHub {
  /** Called for every committed change notice (SP-180). */
  announce(storyId: string): void;
  /** Called when notices may have been missed: every open stream is told. */
  announceAll(): void;
  /** One `void` per hint for the story, coalesced; ends on abort. */
  subscribe(storyId: string, signal: AbortSignal): AsyncIterable<void>;
}

interface Waiter {
  readonly storyId: string;
  pending: boolean;
  wake: (() => void) | undefined;
}

export function createChangeHub(): ChangeHub {
  const waiters = new Set<Waiter>();
  const hint = (w: Waiter): void => {
    w.pending = true;
    w.wake?.();
  };
  return {
    announce(storyId) {
      for (const w of waiters) {
        if (w.storyId === storyId) {
          hint(w);
        }
      }
    },
    announceAll() {
      waiters.forEach(hint);
    },
    subscribe(storyId, signal) {
      const waiter: Waiter = { storyId, pending: false, wake: undefined };
      waiters.add(waiter);
      const leave = (): void => {
        waiters.delete(waiter);
        waiter.wake?.();
      };
      signal.addEventListener('abort', leave, { once: true });
      async function* hints(): AsyncGenerator<void> {
        try {
          while (!signal.aborted) {
            if (!waiter.pending) {
              await new Promise<void>((resolve) => {
                waiter.wake = resolve;
                if (signal.aborted) {
                  resolve();
                }
              });
              waiter.wake = undefined;
              continue;
            }
            waiter.pending = false;
            yield;
          }
        } finally {
          signal.removeEventListener('abort', leave);
          leave();
        }
      }
      return hints();
    },
  };
}
