/** Why a listener ended: its caller left, or `permit` answered no or did not answer. */
export type ListenerEnd = 'left' | 'refused' | 'unanswered';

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
export class LiveListener<T> implements AsyncIterableIterator<T, ListenerEnd> {
  readonly topic: string;
  readonly holder: string;
  /** Set once, by the first end. */
  private ended: ListenerEnd | undefined;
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
    this.end('left');
  }

  /** The next notice, waiting for one; none once closed and none left, or once the caller left. */
  async next(): Promise<IteratorResult<T, ListenerEnd>> {
    while (this.queued === 0 && this.isOpen()) {
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
    this.wake = undefined;
    if (this.queued === 0 || this.input.signal.aborted) {
      return this.toDone();
    }
    this.queued -= 1;
    return { done: false, value: this.input.notice };
  }

  async return(): Promise<IteratorResult<T, ListenerEnd>> {
    this.close();
    return await Promise.resolve(this.toDone());
  }

  [Symbol.asyncIterator](): this {
    return this;
  }

  private readonly abort = (): void => {
    this.close();
  };

  private async recheck(queue: boolean): Promise<void> {
    if (!this.isOpen()) {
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
        this.end('refused');
      } else if ((queue || this.noticeWaiting) && this.isOpen()) {
        // Notices coalesce: a reader that has not caught up still reads the latest state.
        this.queued = Math.min(this.queued + 1, this.input.queued);
        this.wake?.();
      }
    } catch {
      this.end('unanswered');
    } finally {
      this.noticeWaiting = false;
      this.checking = false;
    }
  }

  private end(why: ListenerEnd): void {
    if (!this.isOpen()) {
      return;
    }
    this.ended = why;
    this.onClose(this);
    clearInterval(this.timer);
    this.input.signal.removeEventListener('abort', this.abort);
    this.wake?.();
  }

  private toDone(): IteratorReturnResult<ListenerEnd> {
    // A signal that aborted has already ended the listener.
    return { done: true, value: this.ended ?? 'left' };
  }

  private isOpen(): boolean {
    return this.ended === undefined;
  }
}
