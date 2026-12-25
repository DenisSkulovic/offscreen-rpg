import type { StoryAccessService } from '../../story/story-access.service.js';
import type { StoryListener } from '../../story/story-host.types.js';
import type { Actor, Result } from '../../story/story-play.types.js';
import {
  NOTICE_PATTERN,
  readNoticeStory,
  type NoticeSource,
} from './notice.rules.js';
import { SubscriptionLimitReached } from './progress.errors.js';
import { Subscription, type ChangeNotice } from './subscription.state.js';

/** SP-198: the limits of progress subscriptions (policy, not caller input). */
const SUBSCRIPTION_LIMITS = {
  perUserStory: 2,
  perProcess: 20,
  queuedNotices: 16,
  recheckMs: 15_000,
} as const;

/** This process's open subscriptions and the notices that reach them. */
export class ProgressService implements StoryListener {
  private readonly open = new Set<Subscription>();

  constructor(
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'mayRead'
    >,
  ) {}

  async subscribe(
    actor: Actor,
    storyId: string,
    signal: AbortSignal,
  ): Promise<Result<AsyncIterable<ChangeNotice>>> {
    if (!(await this.readAllowed(actor, storyId))) {
      return { refused: 'not_found' };
    }
    this.requireRoom(actor, storyId);
    return this.openSubscription(actor, storyId, signal);
  }

  /** Offers a notice to this process's subscribers of the story; never throws. */
  announce(storyId: string): void {
    for (const subscription of this.open) {
      if (subscription.storyId === storyId) {
        subscription.deliver();
      }
    }
  }

  /** After a possible gap in notices: every open subscription rechecks and is told. */
  announceAll(): void {
    for (const subscription of this.open) {
      subscription.deliver();
    }
  }

  /**
   * Announces each incoming notice to this process's subscribers and to whoever else listens in
   * it. After the connection came back (an `undefined` message) notices may have been missed, so every
   * open subscription is told. Resolves once the source has the subscription; returns its release.
   */
  async receiveNotices(
    source: NoticeSource,
    alsoTold: readonly StoryListener[] = [],
  ): Promise<() => Promise<void>> {
    const listeners: readonly StoryListener[] = [this, ...alsoTold];
    return await source.subscribePattern(NOTICE_PATTERN, (message, channel) => {
      if (message === undefined) {
        for (const listener of listeners) {
          listener.announceAll();
        }
        return;
      }
      const storyId = readNoticeStory(channel);
      if (storyId !== undefined) {
        for (const listener of listeners) {
          listener.announce(storyId);
        }
      }
    });
  }

  private async readAllowed(actor: Actor, storyId: string): Promise<boolean> {
    return await this.access.inTransaction((tx) =>
      this.access.mayRead(tx, actor, storyId),
    );
  }

  private requireRoom(actor: Actor, storyId: string): void {
    const mine = [...this.open].filter(
      (s) => s.actor.userId === actor.userId && s.storyId === storyId,
    );
    if (
      this.open.size >= SUBSCRIPTION_LIMITS.perProcess ||
      mine.length >= SUBSCRIPTION_LIMITS.perUserStory
    ) {
      throw new SubscriptionLimitReached();
    }
  }

  private openSubscription(
    actor: Actor,
    storyId: string,
    signal: AbortSignal,
  ): Subscription {
    const opened = new Subscription({
      actor,
      storyId,
      signal,
      recheckMs: SUBSCRIPTION_LIMITS.recheckMs,
      queuedNotices: SUBSCRIPTION_LIMITS.queuedNotices,
      readAllowed: () => this.readAllowed(actor, storyId),
      onClose: (s) => this.open.delete(s),
    });
    if (!signal.aborted) {
      this.open.add(opened);
    }
    return opened;
  }
}
