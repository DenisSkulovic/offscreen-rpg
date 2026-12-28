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
  private closed = false;
  private checking = false;
  /** A notice that arrived while permission was being asked; delivered when it is answered (CA-53). */
  private noticeWaiting = false;
  private queued = 0;
  private wake: (() => void) | undefined;
  private readonly timer: NodeJS.Timeout | undefined;
  constructor(
    private readonly input: ListenerInput<T>,
    private readonly onClose: (listener: LiveListener<T>) => void,
  ) {
    this.topic = input.topic;
    this.holder = input.holder;
    if (input.recheckMs !== undefined) {
      this.timer = setInterval(() => {
        this.recheck(false).catch(this.abort);
      }, input.recheckMs);
      this.timer.unref();
    }
    if (input.signal.aborted) {
      this.close();
    } else {
      input.signal.addEventListener('abort', this.abort, { once: true });
    }
  }

  /** A change was committed: ask for permission, then queue a notice. */
  deliver(): void {
    this.recheck(true).catch(this.abort);
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.onClose(this);
    clearInterval(this.timer);
    this.input.signal.removeEventListener('abort', this.abort);
    this.wake?.();
  }

  /** The next notice, waiting for one; none once closed and none left, or once the caller left. */
  async next(): Promise<IteratorResult<T>> {
    while (this.queued === 0 && !this.closed) {
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
    this.wake = undefined;
    if (this.queued === 0 || this.input.signal.aborted) {
      return { done: true, value: undefined };
    }
    this.queued -= 1;
    return { done: false, value: this.input.notice };
  }

  async return(): Promise<IteratorResult<T>> {
    this.close();
    return await Promise.resolve({ done: true, value: undefined });
  }

  [Symbol.asyncIterator](): this {
    return this;
  }

  private readonly abort = (): void => {
    this.close();
  };

  private async recheck(queue: boolean): Promise<void> {
    if (this.closed) {
      return;
    }
    if (this.checking) {
      this.noticeWaiting ||= queue;
      return;
    }
    this.checking = true;
    try {
      const allowed = await this.input.permit();
      if (!allowed) {
        this.close();
      } else if ((queue || this.noticeWaiting) && this.isOpen()) {
        // Notices coalesce: a reader that has not caught up still reads the latest state.
        this.queued = Math.min(this.queued + 1, this.input.queued);
        this.wake?.();
      }
    } catch {
      this.close();
    } finally {
      this.noticeWaiting = false;
      this.checking = false;
    }
  }

  private isOpen(): boolean {
    return !this.closed;
  }
}
