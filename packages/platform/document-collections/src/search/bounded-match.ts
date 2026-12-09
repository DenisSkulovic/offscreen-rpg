import { Worker } from 'node:worker_threads';
import path from 'node:path';
import type { ExtractedLines, LineBounds } from './lines.js';

/** One aggregate operation deadline for a grep (semaphore wait, SQL pages, decoding, matching). */
export const GREP_DEADLINE_MS = 5000;
/** Per-process cap on concurrent grep workers; waiting counts against the deadline. */
export const MAX_GREP_WORKERS = 2;
const RESOURCE_LIMITS = Object.freeze({
  maxOldGenerationSizeMb: 64,
  maxYoungGenerationSizeMb: 16,
  stackSizeMb: 4,
});

/** Why matching stopped before every body was examined. */
export type BoundedMatchStop = 'deadline' | 'aborted' | 'resource';

export class BoundedMatchStopped extends Error {
  constructor(readonly reason: BoundedMatchStop) {
    super(`bounded match stopped: ${reason}`);
    this.name = 'BoundedMatchStopped';
  }
}

export interface BoundedMatchOptions {
  /** The regular expression, as `new RegExp(source, flags)`. */
  readonly source: string;
  readonly flags: string;
  /** Absolute `performance.now()` instant at which the whole operation ends. */
  readonly deadlineAt: number;
  readonly signal?: AbortSignal | undefined;
}

/** Matches bodies in one worker thread; streams one result per body, so earlier results survive a stop. */
export interface BoundedMatcher {
  /** Rejects with `BoundedMatchStopped` once the deadline, the signal or a resource limit ended the worker. */
  matchBody(text: string, bounds?: LineBounds): Promise<ExtractedLines>;
  /** Terminates the worker and releases the permit; idempotent. */
  close(): Promise<void>;
}

// A per-process semaphore (FIFO). Waiting is bounded by the caller's deadline and signal.
let active = 0;
const waiters: (() => void)[] = [];

function acquire(
  deadlineAt: number,
  signal: AbortSignal | undefined,
): Promise<void> {
  if (signal?.aborted === true) {
    return Promise.reject(new BoundedMatchStopped('aborted'));
  }
  if (active < MAX_GREP_WORKERS) {
    active += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const grant = (): void => {
      cleanup();
      active += 1;
      resolve();
    };
    const stop = (reason: BoundedMatchStop): void => {
      cleanup();
      const at = waiters.indexOf(grant);
      if (at !== -1) {
        waiters.splice(at, 1);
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
    waiters.push(grant);
  });
}

function release(): void {
  active -= 1;
  waiters.shift()?.();
}

const isResourceFailure = (error: unknown): boolean =>
  error instanceof RangeError ||
  (error as { code?: unknown } | null)?.code === 'ERR_WORKER_OUT_OF_MEMORY';

/** Opens the matcher for one grep operation: acquires a permit, then starts one worker. */
export async function boundedMatch(
  options: BoundedMatchOptions,
): Promise<BoundedMatcher> {
  const { source, flags, deadlineAt, signal } = options;
  new RegExp(source, flags); // an invalid pattern is the caller's error, before any permit or thread
  await acquire(deadlineAt, signal);
  let worker: Worker;
  try {
    worker = new Worker(path.join(__dirname, 'match-worker.js'), {
      resourceLimits: RESOURCE_LIMITS,
    });
  } catch (error) {
    release();
    throw error;
  }
  let stopped: BoundedMatchStop | undefined;
  let failure: Error | undefined;
  let nextId = 0;
  let pending:
    | {
        id: number;
        resolve: (value: ExtractedLines) => void;
        reject: (error: unknown) => void;
      }
    | undefined;
  let closed: Promise<void> | undefined;

  const settleWith = (error: unknown): void => {
    const current = pending;
    pending = undefined;
    current?.reject(error);
  };
  const stop = (reason: BoundedMatchStop): void => {
    if (stopped !== undefined) {
      return;
    }
    stopped = reason;
    settleWith(new BoundedMatchStopped(reason));
    close().catch(() => undefined);
  };
  const close = (): Promise<void> => {
    closed ??= worker
      .terminate()
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        release();
      });
    return closed;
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
  signal?.addEventListener('abort', onAbort, { once: true });

  worker.on('message', (message: { id: number } & ExtractedLines) => {
    if (pending?.id !== message.id) {
      return;
    }
    const current = pending;
    pending = undefined;
    current.resolve({
      matches: message.matches,
      ...(message.truncatedBy === undefined
        ? {}
        : { truncatedBy: message.truncatedBy }),
    });
  });
  worker.on('error', (error) => {
    if (isResourceFailure(error)) {
      stop('resource');
      return;
    }
    failure = error instanceof Error ? error : new Error(String(error));
    settleWith(failure);
    close().catch(() => undefined);
  });
  worker.on('exit', () => {
    if (stopped === undefined && failure === undefined) {
      stop('resource');
    }
  });
  worker.postMessage({ type: 'init', source, flags });
  if (signal?.aborted === true) {
    stop('aborted');
  }

  return {
    matchBody(text, bounds = {}) {
      if (stopped !== undefined) {
        return Promise.reject(new BoundedMatchStopped(stopped));
      }
      if (failure !== undefined) {
        return Promise.reject(failure);
      }
      if (performance.now() >= deadlineAt) {
        stop('deadline');
        return Promise.reject(new BoundedMatchStopped('deadline'));
      }
      if (pending !== undefined) {
        return Promise.reject(new Error('one body at a time'));
      }
      return new Promise<ExtractedLines>((resolve, reject) => {
        nextId += 1;
        pending = { id: nextId, resolve, reject };
        worker.postMessage({ type: 'body', id: nextId, text, bounds });
      });
    },
    close,
  };
}
