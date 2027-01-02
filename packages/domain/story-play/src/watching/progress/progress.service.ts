import { LiveListeners, type ListenerEnd } from '@offscreen/cache';
import type { StoryAccessService } from '../../story/story-access.service.js';
import type { StoryListener } from '../../story/story-host.types.js';
import type { Actor, Result } from '../../story/story-play.types.js';
import {
  GAP_SPREAD_MS,
  NOTICE_PATTERN,
  NOTICE_PAUSE_MS,
  QUIET_TICK_MS,
  readNoticeStory,
  type NoticeSource,
  type ProgressSignal,
} from './notice.rules.js';
import { SubscriptionLimitReached } from './progress.errors.js';

/** SP-198: the limits of progress subscriptions (policy, not caller input). */
const SUBSCRIPTION_LIMITS = {
  perUserStory: 2,
  perUser: 4,
  perProcess: 1000,
} as const;

/** This process's open subscriptions and the notices that reach them. */
export class ProgressService implements StoryListener {
  private readonly listeners = new LiveListeners<ProgressSignal>();

  constructor(
    private readonly access: Pick<StoryAccessService, 'mayReadNow'>,
    /** SP-198: how many this process holds open. */
    private readonly perProcess: number = SUBSCRIPTION_LIMITS.perProcess,
  ) {}

  /** `stillHeard` is the host's own condition, asked before each look at the right (SP-490). */
  async subscribe(
    actor: Actor,
    storyId: string,
    signal: AbortSignal,
    stillHeard: () => Promise<boolean>,
  ): Promise<Result<AsyncIterable<ProgressSignal, ListenerEnd>>> {
    if (!(await this.access.mayReadNow(actor, storyId))) {
      return { refused: 'not_found' };
    }
    this.requireRoom(actor, storyId);
    return this.listeners.open({
      topic: storyId,
      holder: actor.userId,
      notice: { storyId },
      quiet: 'alive',
      signal,
      tickMs: QUIET_TICK_MS,
      pauseMs: NOTICE_PAUSE_MS,
      permit: async () =>
        (await stillHeard()) && (await this.access.mayReadNow(actor, storyId)),
    });
  }

  /** Offers a notice to this process's subscribers of the story; never throws. */
  announce(storyId: string): void {
    this.listeners.announce(storyId);
  }

  /** After a possible gap in notices: every open subscription rechecks and is told, not at once. */
  announceAll(): void {
    this.listeners.announceAll(GAP_SPREAD_MS);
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

  private requireRoom(actor: Actor, storyId: string): void {
    if (
      this.listeners.size >= this.perProcess ||
      this.listeners.count(actor.userId) >= SUBSCRIPTION_LIMITS.perUser ||
      this.listeners.count(actor.userId, storyId) >=
        SUBSCRIPTION_LIMITS.perUserStory
    ) {
      throw new SubscriptionLimitReached();
    }
  }
}
