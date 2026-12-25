import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { BoundedMatcher } from './bounded-matcher.state.js';
import type { BoundedMatchOptions } from './bounded-matcher.state.js';
import { BoundedMatchStopped } from './grep.errors.js';
import type { BoundedMatchStop } from './grep.types.js';

/** Per-process cap on concurrent grep workers; waiting counts against the caller's deadline. */
const MAX_GREP_WORKERS = 2;

const RESOURCE_LIMITS = Object.freeze({
  maxOldGenerationSizeMb: 64,
  maxYoungGenerationSizeMb: 16,
  stackSizeMb: 4,
});

/**
 * Starts the worker thread of one grep operation's matcher, under the cap of this instance: the
 * module creates one per process. Waiting for a permit is FIFO and bounded by the caller's
 * deadline and signal.
 */
export class MatchWorkerClient {
  private active = 0;
  private readonly waiters: (() => void)[] = [];

  async startMatcher(options: BoundedMatchOptions): Promise<BoundedMatcher> {
    const { source, flags, deadlineAt, signal } = options;
    new RegExp(source, flags); // an invalid pattern is the caller's error, before any permit or thread
    await this.acquirePermit(deadlineAt, signal);
    const release = () => {
      this.releasePermit();
    };
    let worker: Worker;
    try {
      worker = new Worker(
        path.join(import.meta.dirname, 'match-worker.entry.js'),
        {
          resourceLimits: RESOURCE_LIMITS,
        },
      );
    } catch (error) {
      release();
      throw error;
    }
    return new BoundedMatcher(worker, options, release);
  }

  private async acquirePermit(
    deadlineAt: number,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    if (signal?.aborted === true) {
      throw new BoundedMatchStopped('aborted');
    }
    if (this.active < MAX_GREP_WORKERS) {
      this.active += 1;
      return;
    }
    await this.wait(deadlineAt, signal);
  }

  private releasePermit(): void {
    this.active -= 1;
    this.waiters.shift()?.();
  }

  private async wait(
    deadlineAt: number,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    await new Promise<void>((resolve, reject) => {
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
