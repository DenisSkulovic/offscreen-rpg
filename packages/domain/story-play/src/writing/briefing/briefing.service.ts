import { createHash } from 'node:crypto';
import { composeOrientation } from '@offscreen/storyteller';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { LibraryService } from '../../library/library.service.js';
import { readScene } from '../../schemas/look.rules.js';
import type { RunningAttempt } from '../../story/running-attempt.types.js';
import type { StoryAccessService } from '../../story/story-access.service.js';
import type { ExecutionPolicy } from '../../story/story-play.types.js';
import {
  chosenOptionText,
  stepContext,
} from '../../story/step-context.mapper.js';
import { optionsSchema, toolCaptureSchema } from '../../story/stored.schema.js';
import type { BriefedToolContext } from '../../tools/story-tool.types.js';
import type { BriefingRepository } from './briefing.repository.js';
import type { Briefing } from './briefing.types.js';

/** What the Storyteller is told and given for one attempt (SP-52, SP-53). */
export class BriefingService {
  constructor(
    private readonly records: Pick<
      BriefingRepository,
      keyof BriefingRepository
    >,
    private readonly texts: Pick<TextStoreService, 'readText'>,
    private readonly library: Pick<
      LibraryService,
      'readAtHand' | 'readEdition'
    >,
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'readConfiguration'
    >,
    private readonly policy: ExecutionPolicy,
  ) {}

  /**
   * The Library as of the step's base passage, empty for a setup (SP-360), the captured reference
   * Libraries at their captured editions, the captured profile's skills and what the next step may
   * spend (SP-54).
   */
  async readToolScope(attempt: RunningAttempt): Promise<BriefedToolContext> {
    const { storyId, stepId, kind, mode } = attempt;
    const step = await this.records.findStep(stepId);
    if (step === undefined) {
      throw new Error('the step does not exist');
    }
    const capture = toolCaptureSchema.parse(step.capture);
    const edition =
      kind === 'setup' ? 0 : await this.library.readEdition(storyId, step.base);
    return {
      own: { collectionId: capture.libraryId, edition: edition ?? 0 },
      references: capture.references,
      skillVersionIds: capture.profile.skillVersionIds,
      // What a step leaves at hand must fit what the next one, the opening after a setup, may spend.
      nextPolicy:
        this.policy[kind === 'setup' ? 'opening' : 'continuation'][mode],
      mode,
    };
  }

  /** The Storyteller's words for one step, from the story's captured configuration. */
  async compose(attempt: RunningAttempt): Promise<Briefing> {
    const { storyId, stepId, kind, mode } = attempt;
    const step = await this.records.findStep(stepId);
    if (step === undefined) {
      throw new Error('the step to orient does not exist');
    }
    const capture = await this.access.inTransaction((tx) =>
      this.access.readConfiguration(tx, storyId, step.revision),
    );
    const { profile, storytellerPrompt } = capture;
    const limits = this.policy[kind][mode];
    const continuation =
      kind === 'continuation' ? await this.readContinuation(storyId) : null;
    // SP-371: an opening goes on from passage 0, the current setup.
    const atHand =
      kind === 'setup'
        ? []
        : await this.library.readAtHand(
            storyId,
            continuation?.latestNumber ?? 0,
          );
    const stage = await this.readStage(storyId, kind);
    const { instructions, userInput, fixedDigest } = composeOrientation(
      {
        instructions: storytellerPrompt ?? profile.body,
        hasSkills: profile.skillVersionIds.length > 0,
      },
      stepContext({
        capture,
        policy: limits,
        continuation,
        atHand,
        ...(stage !== undefined && { stage }),
      }),
    );
    return {
      instructions,
      userInput,
      instructionIds: {
        fixed: fixedDigest,
        profile: profile.revisionId,
        ...(storytellerPrompt !== null && {
          storytellerPrompt: this.digestText(storytellerPrompt),
        }),
      },
      limits,
    };
  }

  private digestText(text: string): string {
    return createHash('sha256').update(text, 'utf8').digest('hex');
  }

  /** Which step without a continuation this is, if not the opening that writes documents too. */
  private async readStage(storyId: string, kind: RunningAttempt['kind']) {
    if (kind !== 'opening') {
      return kind === 'setup' ? 'setup' : undefined;
    }
    const setup = await this.library.readEdition(storyId, 0);
    return setup === undefined ? undefined : 'opening-after-setup';
  }

  /** The latest passage and the option the participant chose at it. */
  private async readContinuation(storyId: string) {
    const latest = await this.records.findLatestPassage(storyId);
    if (latest === undefined) {
      throw new Error('a continuation has no passage to continue from');
    }
    const choice = await this.records.findChoice(storyId, latest.number);
    const options = optionsSchema.parse(latest.options);
    const text = await this.access.inTransaction((tx) =>
      this.texts.readText(tx, storyId, latest.textId),
    );
    const chosen = choice === undefined ? undefined : options[choice];
    if (text === undefined || chosen === undefined) {
      throw new Error('the passage to continue from cannot be read');
    }
    return {
      latestNumber: latest.number,
      latestPassage: text,
      latestScene: readScene(latest.scene),
      chosenOption: chosenOptionText(chosen),
    };
  }
}
