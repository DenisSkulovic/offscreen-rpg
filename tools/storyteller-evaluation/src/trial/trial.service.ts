import type { Db } from '@offscreen/db';
import type { TestDatabase } from '@offscreen/db/test-database';
import type {
  BeginStoryInput,
  ChooseInput,
  StartInput,
} from '@offscreen/story-play/schemas';

import type { CaseReply, PlayableCase } from '../cases/case.types.js';
import type { ReplyQueueState } from './reply-queue.state.js';
import { TrialRecordState } from './trial-record.state.js';
import type { TrialPreparationService } from './trial-preparation.service.js';
import { StoryStateClient } from './story-state.client.js';
import {
  decideTrialEnd,
  isRefused,
  requireAnswer,
  toBroken,
} from './trial.rules.js';
import { PERSON, STARTER } from './trial.types.js';
import type { TrialEnd, TrialPlay, TrialStory } from './trial.types.js';

export type TrialDatabase = Pick<TestDatabase, 'db' | 'owner' | 'close'>;

interface PlannedStep {
  readonly step: PlayableCase['content']['steps'][number];
  readonly replies: readonly CaseReply[];
  /** The number of a measured step, counted from 1. */
  readonly measured?: number;
}

/** EVL-26. */
const DEADLINE_MS = 60_000;
/** The same in every trial, so that a database used twice shows itself (EVL-23). */
const CLIENT_KEY = 'evaluation';

/** Plays one trial of a case from a database of its own to its end. */
export class TrialService {
  private readonly interruption: Promise<string>;

  constructor(
    private readonly openDatabase: () => Promise<TrialDatabase>,
    private readonly preparation: Pick<TrialPreparationService, 'prepare'>,
    private readonly openStory: (
      db: Db,
      played: PlayableCase,
      replies: ReplyQueueState,
    ) => Promise<TrialStory>,
    interrupted: AbortSignal,
  ) {
    this.interruption = this.awaitAbort(interrupted, 'interrupted');
  }

  /**
   * Never throws: what could not be played is `broken` with its reason (EVL-59). With `recorded`
   * answers the measured steps are answered from them.
   */
  async playTrial(
    played: PlayableCase,
    recorded?: readonly unknown[],
  ): Promise<TrialPlay> {
    const record = new TrialRecordState(recorded);
    try {
      const database = await this.openDatabase();
      try {
        return record.toPlay(await this.playOn(database, played, record));
      } finally {
        await database.close();
      }
    } catch (error) {
      return record.toPlay(toBroken(error));
    }
  }

  private async playOn(
    { db, owner }: TrialDatabase,
    played: PlayableCase,
    record: TrialRecordState,
  ): Promise<TrialEnd> {
    const limit = this.awaitLimit();
    const profileId = await Promise.race([
      this.preparation.prepare(owner, played.content.profile),
      limit,
    ]);
    const story = await this.openStory(db, played, record.replies);
    const end = Promise.race([
      this.playSteps(story, record, played, this.toStart(played, profileId)),
      limit,
    ]).catch(toBroken);
    try {
      return await story.worker.runUntil(end);
    } catch (error) {
      // An end that is known already comes first, and stands (EVL-66).
      return await Promise.race([end, Promise.resolve(toBroken(error))]);
    }
  }

  /** Rejects with what ends a trial from outside: its deadline or an interrupt (EVL-26, EVL-65). */
  private async awaitLimit(): Promise<never> {
    const deadline = this.awaitAbort(
      AbortSignal.timeout(DEADLINE_MS),
      'deadline',
    );
    throw new Error(await Promise.race([deadline, this.interruption]));
  }

  private async awaitAbort(
    signal: AbortSignal,
    reason: string,
  ): Promise<string> {
    if (!signal.aborted) {
      await new Promise((resolve) => {
        signal.addEventListener('abort', resolve, { once: true });
      });
    }
    return reason;
  }

  private toStart(
    { content, instructions, documents }: PlayableCase,
    profileId: string,
  ): StartInput {
    return {
      clientKey: CLIENT_KEY,
      mode: 'scripted',
      // The calls, tokens and cost of the record are read through inspection (EVL-32).
      inspect: true,
      prompt: content.prompt,
      // The first revision, because the database is new.
      profile: { id: profileId, revision: 1 },
      ...(instructions !== undefined && { storytellerPrompt: instructions }),
      ...(documents.length > 0 && { starter: STARTER }),
    };
  }

  private async playSteps(
    story: TrialStory,
    record: TrialRecordState,
    played: PlayableCase,
    start: StartInput,
  ): Promise<TrialEnd> {
    const state = new StoryStateClient(story);
    // A starting Library is the setup; without one the start asks for the first step, a setup.
    if (played.documents.length > 0) {
      const storyId = await this.startStory(story, start, record);
      record.library = await state.readLibrary(storyId, 0);
    }
    let end: TrialEnd | undefined;
    for (const planned of this.listSteps(played)) {
      if (planned.measured === 1) {
        record.libraryBefore = record.library;
      }
      record.replies.load(planned.replies, planned.measured !== undefined);
      await this.askStep(story, record, planned.step, start);
      const { step, measured } = planned;
      record.pending = { step, ...(measured !== undefined && { measured }) };
      record.attempts.push(story.latestAttempt());
      await story.awaitLatestAttempt();
      end = await this.keepStep(state, record, planned);
      if (end !== undefined) {
        break;
      }
    }
    if (end === undefined && record.replies.unused > 0) {
      end = { kind: 'broken', reason: 'recording_left_over' };
    }
    await this.keepFacts(state, record, end);
    return end ?? { kind: 'played' };
  }

  /** Asks Story Play for the step, by starting the story where there is none yet. */
  private async askStep(
    story: TrialStory,
    record: TrialRecordState,
    step: PlannedStep['step'],
    start: StartInput,
  ): Promise<void> {
    if (record.storyId === undefined) {
      await this.startStory(story, start, record);
    } else {
      await this.continueStory(story, record.storyId, step);
    }
  }

  /** Of a broken trial nothing is said about the model. */
  private async keepFacts(
    state: StoryStateClient,
    record: TrialRecordState,
    end: TrialEnd | undefined,
  ): Promise<void> {
    if (end?.kind !== 'broken' && record.storyId !== undefined) {
      record.facts = await state.readFacts(record.storyId);
    }
  }

  /** Keeps what a step left, and says whether the trial ends with it (EVL-46). */
  private async keepStep(
    state: StoryStateClient,
    record: TrialRecordState,
    { step, measured }: PlannedStep,
  ): Promise<TrialEnd | undefined> {
    const { storyId = '', replies } = record;
    const { hasRunOut, left, given, missed } = replies;
    const failure = await state.readFailure(storyId);
    const kept = {
      step,
      ...(measured !== undefined && { measured }),
      replies: given,
    };
    if (failure === undefined) {
      const after = await state.readState(storyId);
      record.library = after.library;
      record.steps.push({ ...kept, state: after });
    } else {
      record.steps.push({ ...kept, failure });
    }
    record.pending = undefined;
    return decideTrialEnd({ measured, failure, hasRunOut, left, missed });
  }

  private listSteps({ content, answer }: PlayableCase): PlannedStep[] {
    return [
      ...content.history,
      ...content.steps.map((step, index) => ({
        step,
        replies: answer[index] ?? [],
        measured: index + 1,
      })),
    ];
  }

  private async startStory(
    story: TrialStory,
    start: StartInput,
    record: TrialRecordState,
  ): Promise<string> {
    const started = await story.commands.start(PERSON, start);
    if (
      isRefused(started)
        ? started.refused === 'start_conflict'
        : started.replayed
    ) {
      throw new Error('shared_state');
    }
    const { storyId } = requireAnswer('start', started);
    record.storyId = storyId;
    // Before its first passage is asked for (EVL-21).
    record.prompt = await new StoryStateClient(story).readPrompt(storyId);
    return storyId;
  }

  /** The opening, or the choice of an option of the latest passage; what is not there is refused. */
  private async continueStory(
    { commands, reading }: TrialStory,
    storyId: string,
    step: PlannedStep['step'],
  ): Promise<void> {
    const { passage, setup } = requireAnswer(
      'readStory',
      await reading.readStory(PERSON, storyId),
    );
    if (typeof step === 'object') {
      if (!passage) {
        throw new Error('choose: the story has no passage');
      }
      const choice: ChooseInput = {
        storyId,
        passage: passage.number,
        option: step.choose,
      };
      requireAnswer('choose', await commands.choose(PERSON, choice));
    } else {
      const offered = setup?.commands.beginStory;
      if (!offered) {
        throw new Error('beginStory: the setup does not offer it');
      }
      const opening: BeginStoryInput = { storyId, ...offered };
      requireAnswer('beginStory', await commands.beginStory(PERSON, opening));
    }
  }
}
