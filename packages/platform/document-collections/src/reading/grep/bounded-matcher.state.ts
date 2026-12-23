import type { Worker } from 'node:worker_threads';
import { errorField } from '../../operations/statement-timeout.rules.js';
import { BoundedMatchStopped } from './grep.errors.js';
import type { BoundedMatchStop } from './grep.types.js';
import type { ExtractedLines, LineBounds } from './lines.rules.js';

export interface BoundedMatchOptions {
  /** The regular expression, as `new RegExp(source, flags)`. */
  readonly source: string;
  readonly flags: string;
  /** Absolute `performance.now()` instant at which the whole operation ends. */
  readonly deadlineAt: number;
  readonly signal?: AbortSignal | undefined;
}

interface Pending {
  readonly id: number;
  readonly resolve: (value: ExtractedLines) => void;
  readonly reject: (error: unknown) => void;
}

const isResourceFailure = (error: unknown): boolean =>
  error instanceof RangeError ||
  errorField(error, 'code') === 'ERR_WORKER_OUT_OF_MEMORY';

/**
 * The matching of one grep operation in one worker thread; it streams one result per body,
 * so earlier results survive a stop.
 */
export class BoundedMatcher {
  private stopped: BoundedMatchStop | undefined;
  private failure: Error | undefined;
  private nextId = 0;
  private pending: Pending | undefined;
  private closed: Promise<void> | undefined;
  private readonly timer: NodeJS.Timeout;

  constructor(
    private readonly worker: Worker,
    private readonly options: BoundedMatchOptions,
    private readonly release: () => void,
  ) {
    const { source, flags, deadlineAt, signal } = options;
    this.timer = setTimeout(
      () => {
        this.stop('deadline');
      },
      Math.max(0, deadlineAt - performance.now()),
    );
    signal?.addEventListener('abort', this.onAbort, { once: true });
    this.listen();
    worker.postMessage({ type: 'init', source, flags });
    if (signal?.aborted === true) {
      this.stop('aborted');
    }
  }

  /** Rejects with `BoundedMatchStopped` once the deadline, the signal or a resource limit ended the worker. */
  matchBody(text: string, bounds?: LineBounds): Promise<ExtractedLines> {
    if (this.stopped !== undefined) {
      return Promise.reject(new BoundedMatchStopped(this.stopped));
    }
    if (this.failure !== undefined) {
      return Promise.reject(this.failure);
    }
    if (performance.now() >= this.options.deadlineAt) {
      this.stop('deadline');
      return Promise.reject(new BoundedMatchStopped('deadline'));
    }
    if (this.pending !== undefined) {
      return Promise.reject(new Error('one body at a time'));
    }
    return new Promise<ExtractedLines>((resolve, reject) => {
      this.nextId += 1;
      this.pending = { id: this.nextId, resolve, reject };
      this.worker.postMessage({
        type: 'body',
        id: this.nextId,
        text,
        bounds: bounds ?? {},
      });
    });
  }

  /** Terminates the worker and releases the permit; idempotent. */
  close(): Promise<void> {
    this.closed ??= this.worker
      .terminate()
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        clearTimeout(this.timer);
        this.options.signal?.removeEventListener('abort', this.onAbort);
        this.release();
      });
    return this.closed;
  }

  private readonly onAbort = (): void => {
    this.stop('aborted');
  };

  private listen(): void {
    this.worker.on('message', (message: { id: number } & ExtractedLines) => {
      this.receive(message);
    });
    this.worker.on('error', (error) => {
      this.fail(error);
    });
    this.worker.on('exit', () => {
      if (this.stopped === undefined && this.failure === undefined) {
        this.stop('resource');
      }
    });
  }

  private receive(message: { id: number } & ExtractedLines): void {
    if (this.pending?.id !== message.id) {
      return;
    }
    const current = this.pending;
    this.pending = undefined;
    current.resolve({
      matches: message.matches,
      ...(message.truncatedBy === undefined
        ? {}
        : { truncatedBy: message.truncatedBy }),
    });
  }

  private fail(error: unknown): void {
    if (isResourceFailure(error)) {
      this.stop('resource');
      return;
    }
    this.failure = error instanceof Error ? error : new Error(String(error));
    this.settleWith(this.failure);
    this.close().catch(() => undefined);
  }

  private stop(reason: BoundedMatchStop): void {
    if (this.stopped !== undefined) {
      return;
    }
    this.stopped = reason;
    this.settleWith(new BoundedMatchStopped(reason));
    this.close().catch(() => undefined);
  }

  private settleWith(error: unknown): void {
    const current = this.pending;
    this.pending = undefined;
    current?.reject(error);
  }
}
