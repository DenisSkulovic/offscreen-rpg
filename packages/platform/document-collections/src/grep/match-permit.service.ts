import { BoundedMatchStopped } from './grep.errors.js';
import type { BoundedMatchStop } from './grep.types.js';

/** Per-process cap on concurrent grep workers; waiting counts against the caller's deadline. */
const MAX_GREP_WORKERS = 2;

/** A per-process semaphore (FIFO). Waiting is bounded by the caller's deadline and signal. */
export class MatchPermitService {
  private active = 0;
  private readonly waiters: (() => void)[] = [];

  acquire(deadlineAt: number, signal: AbortSignal | undefined): Promise<void> {
    if (signal?.aborted === true) {
      return Promise.reject(new BoundedMatchStopped('aborted'));
    }
    if (this.active < MAX_GREP_WORKERS) {
      this.active += 1;
      return Promise.resolve();
    }
    return this.wait(deadlineAt, signal);
  }

  release(): void {
    this.active -= 1;
    this.waiters.shift()?.();
  }

  private wait(
    deadlineAt: number,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const grant = (): void => {
        cleanup();
        this.active += 1;
        resolve();
      };
      const stop = (reason: BoundedMatchStop): void => {
        cleanup();
        const at = this.waiters.indexOf(grant);
        if (at !== -1) {
          this.waiters.splice(at, 1);
        }
        reject(new BoundedMatchStopped(reason));
      };
      const onAbort = (): void => {
        stop('aborted');
      };
      const timer = setTimeout(
        () => {
          stop('deadline');
        },
        Math.max(0, deadlineAt - performance.now()),
      );
      const cleanup = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiters.push(grant);
    });
  }
}
