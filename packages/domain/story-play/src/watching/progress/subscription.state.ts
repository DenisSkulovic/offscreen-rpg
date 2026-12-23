import type { Actor } from '../../story/story-play.types.js';

export interface ChangeNotice {
  readonly storyId: string;
}

/** What one subscription is opened with. */
export interface SubscriptionInput {
  readonly actor: Actor;
  readonly storyId: string;
  readonly signal: AbortSignal;
  readonly recheckMs: number;
  readonly queuedNotices: number;
  readonly readAllowed: () => Promise<boolean>;
  readonly onClose: (subscription: Subscription) => void;
}

/** One subscription: queues notices, rechecks read capability, and ends on abort or lost rights. */
export class Subscription implements AsyncIterableIterator<ChangeNotice> {
  readonly actor: Actor;
  readonly storyId: string;
  private closed = false;
  private checking = false;
  /** A notice that arrived while a recheck was running; delivered when it ends (SP-180). */
  private noticeWaiting = false;
  private queued = 0;
  private wake: (() => void) | undefined;
  private readonly timer: NodeJS.Timeout;
  private readonly abort = (): void => {
    this.close();
  };

  constructor(private readonly input: SubscriptionInput) {
    this.actor = input.actor;
    this.storyId = input.storyId;
    this.timer = setInterval(() => {
      this.recheck(false).catch(this.abort);
    }, input.recheckMs);
    this.timer.unref();
    if (input.signal.aborted) {
      this.close();
    } else {
      input.signal.addEventListener('abort', this.abort, { once: true });
    }
  }

  /** A change was committed: recheck rights, then queue a notice. */
  deliver(): void {
    this.recheck(true).catch(this.abort);
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.input.onClose(this);
    clearInterval(this.timer);
    this.input.signal.removeEventListener('abort', this.abort);
    this.wake?.();
  }

  async next(): Promise<IteratorResult<ChangeNotice>> {
    while (this.queued === 0 && !this.closed) {
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
    this.wake = undefined;
    if (this.queued === 0) {
      return { done: true, value: undefined };
    }
    this.queued -= 1;
    return { done: false, value: { storyId: this.storyId } };
  }

  return(): Promise<IteratorResult<ChangeNotice>> {
    this.close();
    return Promise.resolve({ done: true, value: undefined });
  }

  [Symbol.asyncIterator](): this {
    return this;
  }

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
      const allowed = await this.input.readAllowed();
      if (!allowed) {
        this.close();
      } else if ((queue || this.noticeWaiting) && this.isOpen()) {
        // Notices coalesce: a reader that has not caught up still reads the latest state.
        this.queued = Math.min(this.queued + 1, this.input.queuedNotices);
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
