import type { StorySetupService } from '../setup/story-setup.service.js';
import {
  beginStoryInputSchema,
  changePromptInputSchema,
  chooseInputSchema,
  keepSetupInputSchema,
  requestSetupInputSchema,
  retryInputSchema,
  startInputSchema,
} from '../schemas/shapes.schema.js';
import type {
  FundedTransaction,
  SpendingService,
} from '../spending/spending.service.js';
import type { StoryHostClient } from '../story/story-host.client.js';
import type { Actor, Result } from '../story/story-play.types.js';
import type {
  AdmittedStep,
  NextAttempt,
  StepAdmissionService,
} from './admission/step-admission.service.js';
import type { StartedStory, StoryStartService } from './story-start.service.js';

/** The step that a command before the story begins led to. */
export interface RequestedStep {
  readonly stepId: string;
  /** True when this command was made before and the step it opened then is the answer. */
  readonly replayed: boolean;
}

export interface ChosenOption {
  readonly stepId: string;
  /** True when this choice was made before and the step it opened then is the answer. */
  readonly replayed: boolean;
}

/**
 * A participant's commands: each parses, saves in one finance transaction and, if it opened a
 * step, sends the Storyteller to write.
 */
export class StoryCommandService {
  constructor(
    private readonly spending: Pick<SpendingService, 'inTransaction'>,
    private readonly steps: Pick<
      StepAdmissionService,
      'continueFrom' | 'retry'
    >,
    private readonly host: Pick<StoryHostClient, 'launchAttempt' | 'announce'>,
    private readonly setup: Pick<
      StorySetupService,
      'openAnother' | 'changePrompt' | 'keep' | 'openFirstPassage'
    >,
    private readonly starts: Pick<StoryStartService, 'save'>,
  ) {}

  /** The story and its first step are saved together, in one transaction, or not at all (SP-15). */
  async start(actor: Actor, request: unknown): Promise<Result<StartedStory>> {
    const parsed = startInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }
    const input = parsed.data;

    const outcome = await this.starts.save(actor, input);
    if ('refused' in outcome) {
      return outcome;
    }

    const { newAttemptId, ...started } = outcome;
    if (newAttemptId !== undefined) {
      await this.host.launchAttempt(
        started.storyId,
        newAttemptId,
        actor.userId,
      );
    } else if (input.starter !== undefined && !started.replayed) {
      await this.host.announce(started.storyId);
    }
    return started;
  }

  async choose(actor: Actor, request: unknown): Promise<Result<ChosenOption>> {
    const parsed = chooseInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }
    const choice = parsed.data;

    return await this.openStep(actor, choice.storyId, (funding) =>
      this.steps.continueFrom(funding, actor, choice),
    );
  }

  /** Another setup before the story begins (SP-364). */
  async requestSetup(
    actor: Actor,
    request: unknown,
  ): Promise<Result<RequestedStep>> {
    const parsed = requestSetupInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }
    const command = parsed.data;

    return await this.openStep(actor, command.storyId, (funding) =>
      this.setup.openAnother(funding, actor, command),
    );
  }

  /** Another Story Prompt before the story begins; it starts and costs nothing (SP-365). */
  async changePrompt(
    actor: Actor,
    request: unknown,
  ): Promise<Result<{ readonly revision: number }>> {
    const parsed = changePromptInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }

    const change = parsed.data;

    return await this.saveAndAnnounce(actor, change.storyId, ({ tx }) =>
      this.setup.changePrompt(tx, actor, change),
    );
  }

  /** The current setup stands for the changed Story Prompt (SP-367). */
  async keepSetup(
    actor: Actor,
    request: unknown,
  ): Promise<Result<{ readonly setup: number }>> {
    const parsed = keepSetupInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }

    const kept = parsed.data;

    return await this.saveAndAnnounce(actor, kept.storyId, ({ tx }) =>
      this.setup.keep(tx, actor, kept),
    );
  }

  /** The first passage: the story begins (SP-368). */
  async beginStory(
    actor: Actor,
    request: unknown,
  ): Promise<Result<RequestedStep>> {
    const parsed = beginStoryInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }
    const command = parsed.data;

    return await this.openStep(actor, command.storyId, (funding) =>
      this.setup.openFirstPassage(funding, actor, command),
    );
  }

  async retry(actor: Actor, request: unknown): Promise<Result<NextAttempt>> {
    const parsed = retryInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }
    const failed = parsed.data;

    const next = await this.spending.inTransaction(
      actor,
      async (funding) => await this.steps.retry(funding, actor, failed),
    );
    if ('refused' in next) {
      return next;
    }

    if (!next.replayed) {
      await this.host.launchAttempt(
        failed.storyId,
        next.attemptId,
        actor.userId,
      );
    }
    return next;
  }

  /**
   * Saves a change that opens no step, and tells the story's other open pages once it is committed
   * (SP-180). A repeat tells them again, in case the first notice was lost.
   */
  private async saveAndAnnounce<T extends object>(
    actor: Actor,
    storyId: string,
    save: (funding: FundedTransaction) => Promise<T>,
  ): Promise<Result<T>> {
    const saved = await this.spending.inTransaction(actor, save);
    if (!('refused' in saved)) {
      await this.host.announce(storyId);
    }
    return saved;
  }

  /** Saves the step a command leads to, and launches its attempt only if this call opened it. */
  private async openStep(
    actor: Actor,
    storyId: string,
    open: (funding: FundedTransaction) => Promise<AdmittedStep>,
  ): Promise<Result<RequestedStep>> {
    const step = await this.spending.inTransaction(actor, open);
    if ('refused' in step) {
      return step;
    }

    const { stepId, newAttemptId } = step;
    if (newAttemptId !== undefined) {
      await this.host.launchAttempt(storyId, newAttemptId, actor.userId);
    }
    return { stepId, replayed: newAttemptId === undefined };
  }
}
