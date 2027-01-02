/** Why a listener ended: its caller left, `permit` answered no, or twice in a row did not answer. */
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
  /** Whether it may still be told; asked, never decided here. A failure is no answer. */
  readonly permit: () => Promise<boolean>;
  /** How long a reader waits without a change before permission is asked all the same. */
  readonly tickMs: number;
  /** How long after a notice was given the next one is given at the earliest. */
  readonly pauseMs: number;
}

/**
 * One open listener. It works only while its reader waits: for a change or a tick, then until it
 * may ask again, then for permission, right before it gives. So no two asks of one listener run
 * at once.
 */
export class LiveListener<T> implements AsyncIterableIterator<T, ListenerEnd> {
  readonly topic: string;
  readonly holder: string;
  /** Set once, by the first end. */
  private ended: ListenerEnd | undefined;
  /** The one mark of what waits for the reader. */
  private changed = false;
  /**
   * Until when, by `performance.now()`, permission is not asked, whatever changes: the pause
   * after a notice, or the tick after an ask without an answer.
   */
  private heldUntil = 0;
  /** The last ask had no answer; another one without ends the listener. */
  private unanswered = false;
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
      await this.waitOutHold();
      if (!(await this.askPermission())) {
        continue;
      }
      // Read after the answer: it tells a change that was announced while it was asked too.
      const value = this.changed ? this.input.notice : this.input.quiet;
      if (this.changed) {
        this.heldUntil = performance.now() + this.input.pauseMs;
        this.changed = false;
      }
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
    if (!this.changed && this.isOpen()) {
      await this.sleep(this.input.tickMs);
    }
  }

  /** A change wakes the sleep too, so the time left is read again; only an end cuts it short. */
  private async waitOutHold(): Promise<void> {
    let left = this.heldUntil - performance.now();
    while (left > 0 && this.isOpen()) {
      await this.sleep(left);
      left = this.heldUntil - performance.now();
    }
  }

  /** Until the time is over, or a change or the end wakes it; leaves no timer behind. */
  private async sleep(ms: number): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    await new Promise<void>((resolve) => {
      this.wake = resolve;
      timer = setTimeout(resolve, ms);
      timer.unref();
    });
    clearTimeout(timer);
    this.wake = undefined;
  }

  /** Whether the answer is yes and the listener still open; an ended listener asks nothing. */
  private async askPermission(): Promise<boolean> {
    if (!this.isOpen()) {
      return false;
    }
    try {
      if (await this.input.permit()) {
        this.unanswered = false;
        // It may have ended while it was asked.
        return this.isOpen();
      }
      this.end('refused');
    } catch {
      this.holdOrEnd();
    }
    return false;
  }

  /** What changed stays marked, for the next yes. */
  private holdOrEnd(): void {
    if (this.unanswered) {
      this.end('unanswered');
      return;
    }
    this.unanswered = true;
    this.heldUntil = performance.now() + this.input.tickMs;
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
