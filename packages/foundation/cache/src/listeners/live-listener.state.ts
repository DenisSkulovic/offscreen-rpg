/** Why a listener ended: its caller left, or `permit` answered no or did not answer. */
export type ListenerEnd = 'left' | 'refused' | 'unanswered';

/** What one listener is opened with. */
export interface ListenerInput<T> {
  /** What it listens to. */
  readonly topic: string;
  /** Who holds it, for counting. */
  readonly holder: string;
  /** What it gives for a change. */
  readonly notice: T;
  /** What it gives at a quiet tick; nothing when absent. */
  readonly quiet?: T | undefined;
  readonly signal: AbortSignal;
  /** Whether it may still be told; asked, never decided here. A failure ends the listener. */
  readonly permit: () => Promise<boolean>;
  /** How long a reader waits without a change before permission is asked all the same. */
  readonly tickMs: number;
}

/**
 * One open listener. It works only while its reader waits: for a change or a tick, then for
 * permission, right before it gives. So no two asks of one listener run at once.
 */
export class LiveListener<T> implements AsyncIterableIterator<T, ListenerEnd> {
  readonly topic: string;
  readonly holder: string;
  /** Set once, by the first end. */
  private ended: ListenerEnd | undefined;
  /** The one mark of what waits for the reader. */
  private changed = false;
  private wake: (() => void) | undefined;

  constructor(
    private readonly input: ListenerInput<T>,
    private readonly onClose: (listener: LiveListener<T>) => void,
  ) {
    this.topic = input.topic;
    this.holder = input.holder;
    if (input.signal.aborted) {
      this.close();
    } else {
      input.signal.addEventListener('abort', this.abort, { once: true });
    }
  }

  /** A change was committed. */
  deliver(): void {
    this.changed = true;
    this.wake?.();
  }

  close(): void {
    this.end('left');
  }

  /** The next value the reader may have; done with the reason once the listener has ended. */
  async next(): Promise<IteratorResult<T, ListenerEnd>> {
    while (this.isOpen()) {
      await this.waitForChangeOrTick();
      await this.askPermission();
      if (!this.isOpen()) {
        break;
      }
      // Read after the answer: it tells a change that was announced while it was asked too.
      const value = this.changed ? this.input.notice : this.input.quiet;
      this.changed = false;
      if (value !== undefined) {
        return { done: false, value };
      }
    }
    return this.toDone();
  }

  async return(): Promise<IteratorResult<T, ListenerEnd>> {
    this.close();
    return await Promise.resolve(this.toDone());
  }

  [Symbol.asyncIterator](): AsyncIterableIterator<T, ListenerEnd> {
    return this;
  }

  private readonly abort = (): void => {
    this.close();
  };

  private async waitForChangeOrTick(): Promise<void> {
    if (this.changed || !this.isOpen()) {
      return;
    }
    let tick: NodeJS.Timeout | undefined;
    await new Promise<void>((resolve) => {
      this.wake = resolve;
      tick = setTimeout(resolve, this.input.tickMs);
      tick.unref();
    });
    clearTimeout(tick);
    this.wake = undefined;
  }

  /** Ends the listener on a no and on no answer; an ended listener asks nothing. */
  private async askPermission(): Promise<void> {
    if (!this.isOpen()) {
      return;
    }
    try {
      if (!(await this.input.permit())) {
        this.end('refused');
      }
    } catch {
      this.end('unanswered');
    }
  }

  private end(why: ListenerEnd): void {
    if (!this.isOpen()) {
      return;
    }
    this.ended = why;
    this.onClose(this);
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
