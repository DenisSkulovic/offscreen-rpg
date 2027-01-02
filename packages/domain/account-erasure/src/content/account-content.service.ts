import type { Db } from '@offscreen/db';
import type { DocumentCollectionServices } from '@offscreen/document-collections';
import type { StoryServices } from '@offscreen/stories';
import type { createStoryErasure } from '@offscreen/story-play/worker';
import type { StorytellerServices } from '@offscreen/storyteller';
import type { RunBudgetState } from '../budget/run-budget.state.js';
import { describeFailure } from '../failure/failure.rules.js';
import type { ContentOutcome, ContentStep, StepEnd } from './content.types.js';

type Stop = Exclude<ContentOutcome, { readonly kind: 'erased' }>;

/** Erases everything one account has beside its details, each unit its own part, in order. */
export class AccountContentService {
  constructor(
    private readonly db: Db,
    private readonly members: Pick<
      StoryServices['members'],
      'listStoriesOf' | 'leaveShared'
    >,
    private readonly stories: ReturnType<typeof createStoryErasure>,
    private readonly shared: Pick<
      DocumentCollectionServices['collections'],
      'leaveSharedCollections'
    >,
    private readonly own: Pick<
      DocumentCollectionServices['ownCollections'],
      'eraseOwnCollections'
    >,
    private readonly profiles: Pick<
      StorytellerServices['erasure'],
      'eraseAccount'
    >,
  ) {}

  /**
   * Each step commits by itself, so a later call finishes what this one leaves. The stories go
   * first: they hold the collections and the profile revisions of the other steps.
   */
  async erasePrivateContent(
    userId: string,
    budget: RunBudgetState,
  ): Promise<ContentOutcome> {
    return (
      (await this.endStep('stories', () =>
        this.eraseStories(userId, budget),
      )) ??
      (await this.endStep('shared-collections', () =>
        this.leaveCollections(userId, budget),
      )) ??
      (await this.endStep('own-collections', () =>
        this.eraseCollections(userId, budget),
      )) ??
      (await this.endStep('profiles', () => this.eraseProfiles(userId))) ?? {
        kind: 'erased',
      }
    );
  }

  /** What ends the account's turn, and nothing when the next step may run. */
  private async endStep(
    step: ContentStep,
    work: () => Promise<StepEnd>,
  ): Promise<Stop | undefined> {
    try {
      const end = await work();
      if (end === 'done') {
        return undefined;
      }
      return end === 'out_of_time'
        ? { kind: 'unfinished' }
        : { kind: 'failed', step, failure: end };
    } catch (error) {
      return { kind: 'failed', step, ...describeFailure(error) };
    }
  }

  /** A story that is left or erased is not listed again, so one that is ends the turn (AE-16). */
  private async eraseStories(
    userId: string,
    budget: RunBudgetState,
  ): Promise<StepEnd> {
    const handled = new Set<string>();
    for (;;) {
      const listed = await this.members.listStoriesOf(this.db, userId);
      if (listed.length === 0) {
        return 'done';
      }
      if (listed.some((storyId) => handled.has(storyId))) {
        return 'still_listed';
      }
      for (const storyId of listed) {
        if (!budget.allowsBeginning()) {
          return 'out_of_time';
        }
        await this.leaveOrErase(userId, storyId);
        handled.add(storyId);
      }
    }
  }

  private async leaveOrErase(userId: string, storyId: string): Promise<void> {
    const { kind } = await this.members.leaveShared(this.db, {
      storyId,
      userId,
    });
    if (kind === 'sole') {
      await this.stories.erase(storyId);
    }
  }

  private async leaveCollections(
    userId: string,
    budget: RunBudgetState,
  ): Promise<StepEnd> {
    while (budget.allowsBeginning()) {
      const { left, more } = await this.shared.leaveSharedCollections(this.db, {
        userId,
      });
      if (!more) {
        return 'done';
      }
      if (left === 0) {
        return 'still_listed';
      }
    }
    return 'out_of_time';
  }

  /** One at a time, so that the deadline is asked between two collections. */
  private async eraseCollections(
    userId: string,
    budget: RunBudgetState,
  ): Promise<StepEnd> {
    while (budget.allowsBeginning()) {
      const result = await this.own.eraseOwnCollections(this.db, { userId }, 1);
      if (result.kind === 'in_use') {
        return 'in_use';
      }
      if (!result.more) {
        return 'done';
      }
      if (result.erased === 0) {
        return 'still_listed';
      }
    }
    return 'out_of_time';
  }

  private async eraseProfiles(userId: string): Promise<StepEnd> {
    await this.profiles.eraseAccount(this.db, { userId });
    return 'done';
  }
}
