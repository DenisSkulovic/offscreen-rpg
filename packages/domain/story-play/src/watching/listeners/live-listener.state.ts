/** What one listener is opened with. */
export interface ListenerInput<T> {
  /** What it listens to. */
  readonly topic: string;
  /** Who holds it, for counting. */
  readonly holder: string;
  /** What it gives for a notice. */
  readonly notice: T;
  readonly signal: AbortSignal;
  /** Whether it may still be told; asked, never decided here. A failure ends the listener. */
  readonly permit: () => Promise<boolean>;
  /** How many notices wait at most; one more is dropped. */
  readonly queued: number;
  /** The time between two asks without a notice; never asked so when absent. */
  readonly recheckMs?: number;
}

/** One open listener: queues notices, asks for permission, and ends on abort or refusal. */
export class LiveListener<T> implements AsyncIterableIterator<T> {
  readonly topic: string;
  readonly holder: string;

  constructor(
    input: ListenerInput<T>,
    private readonly onClose: (listener: LiveListener<T>) => void,
  ) {
    this.topic = input.topic;
    this.holder = input.holder;
  }

  /** A change was committed: ask for permission, then queue a notice. */
  deliver(): void {
    throw new Error('not built');
  }

  close(): void {
    this.onClose(this);
  }

  next(): Promise<IteratorResult<T>> {
    return Promise.reject(new Error('not built'));
  }

  return(): Promise<IteratorResult<T>> {
    return Promise.reject(new Error('not built'));
  }

  [Symbol.asyncIterator](): this {
    return this;
  }
}
