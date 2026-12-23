import {
  composeOrientation,
  type ProfilePinService,
} from '@offscreen/storyteller';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import { z } from 'zod';
import type { LibraryService } from '../../library/library.service.js';
import type { RunningAttempt } from '../../story/running-attempt.types.js';
import type { StoryAccessService } from '../../story/story-access.service.js';
import type { ExecutionPolicy } from '../../story/story-play.types.js';
import {
  chosenOptionText,
  stepContext,
} from '../../story/step-context.mapper.js';
import { readText } from '../../story/stored-text.rules.js';
import type { BriefedToolContext } from '../../tools/story-tool.types.js';
import type { BriefingRepository } from './briefing.repository.js';
import type { Briefing } from './briefing.types.js';

/** What the step's tools need of its captured configuration. */
const captureTools = z.looseObject({
  libraryId: z.string(),
  profile: z.looseObject({ skillVersionIds: z.array(z.string()) }),
  references: z.array(
    z.looseObject({
      collectionId: z.string(),
      edition: z.int(),
      alias: z.string(),
    }),
  ),
});

const passageOptions = z.array(
  z.object({ label: z.string(), risk: z.string().optional() }),
);

/** What the Storyteller is told and given for one attempt (SP-52, SP-53). */
export class BriefingService {
  constructor(
    private readonly records: Pick<
      BriefingRepository,
      keyof BriefingRepository
    >,
    private readonly texts: Pick<TextStoreService, 'readTexts'>,
    private readonly profiles: Pick<ProfilePinService, 'readRevision'>,
    private readonly library: Pick<LibraryService, 'readAtHand'>,
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'readConfiguration'
    >,
    private readonly policy: ExecutionPolicy,
  ) {}

  /** Whether the story's configuration is still the one this step was admitted on. */
  async matchesAdmitted({
    storyId,
    stepId,
  }: Pick<RunningAttempt, 'storyId' | 'stepId'>): Promise<boolean> {
    const step = await this.records.findStep(stepId);
    const current = await this.access.inTransaction((tx) =>
      this.access.readConfiguration(tx, storyId),
    );
    return step?.revision === current.configurationRevision;
  }

  /**
   * The Library as of the step's base passage, the captured reference Libraries at their captured
   * editions, the captured profile's skills and what the next step may spend (SP-54).
   */
  async readToolScope(attempt: RunningAttempt): Promise<BriefedToolContext> {
    const { storyId, stepId, mode } = attempt;
    const step = await this.records.findStep(stepId);
    if (step === undefined) {
      throw new Error('the step does not exist');
    }
    const capture = captureTools.parse(step.capture);
    const edition = await this.records.findPassageEdition(storyId, step.base);
    return {
      own: { collectionId: capture.libraryId, edition: edition ?? 0 },
      references: capture.references,
      skillVersionIds: capture.profile.skillVersionIds,
      // What a passage offers next must fit what the next step may spend.
      nextPolicy: this.policy.continuation[mode],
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
    const { profileId, revisionId } = capture.profile;
    const profile = await this.access.inTransaction((tx) =>
      this.profiles.readRevision(tx, { profileId, revisionId }),
    );
    const limits = this.policy[kind][mode];
    const continuation =
      kind === 'opening' ? null : await this.readContinuation(storyId);
    const atHand =
      continuation === null
        ? []
        : await this.library.readAtHand(storyId, continuation.number);
    const { instructions, userInput } = composeOrientation(
      {
        instructions: capture.storytellerPrompt ?? profile.body,
        hasSkills: profile.skillVersionIds.length > 0,
      },
      stepContext({ capture, policy: limits, continuation, atHand }),
    );
    return { instructions, userInput, limits };
  }

  /** The latest passage and the option the participant chose at it. */
  private async readContinuation(storyId: string) {
    const latest = await this.records.findLatestPassage(storyId);
    if (latest === undefined) {
      throw new Error('a continuation has no passage to continue from');
    }
    const choice = await this.records.findChoice(storyId, latest.number);
    const options = passageOptions.parse(latest.options);
    const [stored] = await this.access.inTransaction((tx) =>
      this.texts.readTexts(tx, storyId, [latest.textId]),
    );
    const text = readText(stored);
    const chosen = choice === undefined ? undefined : options[choice];
    if (text === undefined || chosen === undefined) {
      throw new Error('the passage to continue from cannot be read');
    }
    return {
      number: latest.number,
      latestPassage: text,
      chosenOption: chosenOptionText(chosen),
    };
  }
}
