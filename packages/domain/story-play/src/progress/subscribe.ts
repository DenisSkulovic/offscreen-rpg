import type { Db } from '@offscreen/db';
import { mayRead } from '../commands/story.js';
import type { Actor, Result } from '../commands/shared.js';

/** SP-198: the limits of progress subscriptions (policy, not caller input). */
export const SUBSCRIPTION_LIMITS = {
  perUserStory: 2,
  perProcess: 20,
  queuedNotices: 16,
  recheckMs: 15_000,
} as const;

/** Too many open subscriptions; the host answers 429. Nothing was opened. */
export class SubscriptionLimitReached extends Error {
  readonly code = 'rate_limited';
  constructor() {
    super('story play: too many open subscriptions');
    this.name = 'SubscriptionLimitReached';
  }
}

export interface ChangeNotice {
  readonly storyId: string;
}

/** One subscription: queues notices, rechecks read capability, and ends on abort or lost rights. */
class Subscription implements AsyncIterableIterator<ChangeNotice> {
  private closed = false;
  private checking = false;
  /** A notice that arrived while a recheck was running; delivered when it ends (SP-180). */
  private noticeWaiting = false;
  private queued = 0;
  private wake: (() => void) | undefined;
  /** Set by the registry that tracks this subscription. */
  onClose: ((subscription: Subscription) => void) | undefined;
  private readonly timer: NodeJS.Timeout;
  private readonly abort = (): void => {
    this.close();
  };

  constructor(
    private readonly db: Db,
    readonly actor: Actor,
    readonly storyId: string,
    private readonly signal: AbortSignal,
  ) {
    this.timer = setInterval(() => {
      this.recheck(false).catch(this.abort);
    }, SUBSCRIPTION_LIMITS.recheckMs);
    this.timer.unref();
    if (signal.aborted) {
      this.close();
    } else {
      signal.addEventListener('abort', this.abort, { once: true });
    }
  }

  /** A change was committed: recheck rights, then queue a notice. */
  deliver(): void {
    this.recheck(true).catch(this.abort);
  }

  private isOpen(): boolean {
    return !this.closed;
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.onClose?.(this);
    clearInterval(this.timer);
    this.signal.removeEventListener('abort', this.abort);
    this.wake?.();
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
      const allowed = await this.db.transaction((tx) =>
        mayRead(tx, this.actor, this.storyId),
      );
      if (!allowed) {
        this.close();
      } else if ((queue || this.noticeWaiting) && this.isOpen()) {
        // Notices coalesce: a reader that has not caught up still reads the latest state.
        this.queued = Math.min(
          this.queued + 1,
          SUBSCRIPTION_LIMITS.queuedNotices,
        );
        this.wake?.();
      }
    } catch {
      this.close();
    } finally {
      this.noticeWaiting = false;
      this.checking = false;
    }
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
}

/** The open subscriptions of this process; a notice reaches them, then the configured sink. */
export function createSubscriptions(db: Db) {
  const open = new Set<Subscription>();

  async function subscribe(
    actor: Actor,
    storyId: string,
    signal: AbortSignal,
  ): Promise<Result<AsyncIterable<ChangeNotice>>> {
    if (!(await db.transaction((tx) => mayRead(tx, actor, storyId)))) {
      return { refused: 'not_found' };
    }
    const mine = [...open].filter(
      (s) => s.actor.userId === actor.userId && s.storyId === storyId,
    );
    if (
      open.size >= SUBSCRIPTION_LIMITS.perProcess ||
      mine.length >= SUBSCRIPTION_LIMITS.perUserStory
    ) {
      throw new SubscriptionLimitReached();
    }
    const opened = new Subscription(db, actor, storyId, signal);
    opened.onClose = (s) => open.delete(s);
    if (!signal.aborted) {
      open.add(opened);
    }
    return opened;
  }

  /** Offers a notice to this process's subscribers of the story; never throws. */
  function announce(storyId: string): void {
    for (const subscription of open) {
      if (subscription.storyId === storyId) {
        subscription.deliver();
      }
    }
  }

  /** After a possible gap in notices: every open subscription rechecks and is told. */
  function announceAll(): void {
    for (const subscription of open) {
      subscription.deliver();
    }
  }

  return { subscribe, announce, announceAll };
}
