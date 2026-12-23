import { and, desc, eq } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import type { ConfigurationCapture } from '@offscreen/stories';
import {
  storyAttempt,
  storyChoice,
  storyPassage,
  storySetting,
  storyStep,
} from '../../db/tables/progression.table.js';
import type { Mode } from '../../story/story-play.types.js';
import { toStepCapture } from './step-capture.mapper.js';

/** The story's mode (SP-120) and whether it may be inspected (SP-140), written once by its start. */
export interface StorySetting {
  readonly mode: Mode;
  readonly inspect: boolean;
}

/** What admitting a step saves and reads: the setting, the step, the choice and the attempt. */
export class StepAdmissionRepository {
  constructor(private readonly clock: () => Date) {}

  /** The time deadlines are counted from. */
  now(): Date {
    return this.clock();
  }

  async saveSetting(
    tx: Tx,
    storyId: string,
    setting: StorySetting,
  ): Promise<void> {
    await tx.insert(storySetting).values({ storyId, ...setting });
  }

  async findSetting(
    tx: Executor,
    storyId: string,
  ): Promise<StorySetting | undefined> {
    const [row] = await tx
      .select({ mode: storySetting.mode, inspect: storySetting.inspect })
      .from(storySetting)
      .where(eq(storySetting.storyId, storyId));
    return (
      row && {
        mode: row.mode === 'live' ? 'live' : 'scripted',
        inspect: row.inspect,
      }
    );
  }

  /** The mode of a story that was started; one without a setting is a defect. */
  async readMode(tx: Executor, storyId: string): Promise<Mode> {
    const setting = await this.findSetting(tx, storyId);
    if (setting === undefined) {
      throw new Error(`story ${storyId} has no setting`);
    }
    return setting.mode;
  }

  /** The opening step of a story: the first one, which its start makes. */
  async saveOpeningStep(
    tx: Tx,
    step: {
      stepId: string;
      storyId: string;
      configuration: ConfigurationCapture;
    },
  ): Promise<void> {
    await tx.insert(storyStep).values({
      id: step.stepId,
      storyId: step.storyId,
      base: 0,
      kind: 'opening',
      configurationRevision: step.configuration.configurationRevision,
      capture: toStepCapture(step.configuration),
    });
  }

  async findOpeningStep(tx: Tx, storyId: string) {
    const [step] = await tx
      .select()
      .from(storyStep)
      .where(and(eq(storyStep.storyId, storyId), eq(storyStep.base, 0)));
    return step;
  }

  async findChoice(tx: Tx, storyId: string, passage: number) {
    const [choice] = await tx
      .select()
      .from(storyChoice)
      .where(
        and(eq(storyChoice.storyId, storyId), eq(storyChoice.passage, passage)),
      );
    return choice;
  }

  /** The passage a participant may choose on now, with the options it offers. */
  async findLatestPassage(tx: Tx, storyId: string) {
    const [passage] = await tx
      .select({ number: storyPassage.number, options: storyPassage.options })
      .from(storyPassage)
      .where(eq(storyPassage.storyId, storyId))
      .orderBy(desc(storyPassage.number))
      .limit(1);
    return passage;
  }

  /** The step first, because the choice refers to it. */
  async saveChoice(
    tx: Tx,
    choice: Omit<typeof storyChoice.$inferInsert, 'createdAt'>,
    configuration: ConfigurationCapture,
  ): Promise<void> {
    const { stepId, storyId, passage } = choice;
    await tx.insert(storyStep).values({
      id: stepId,
      storyId,
      base: passage,
      kind: 'continuation',
      configurationRevision: configuration.configurationRevision,
      capture: toStepCapture(configuration),
    });
    await tx.insert(storyChoice).values(choice);
  }

  /** Only an attempt of this story is found. */
  async findRetried(tx: Tx, storyId: string, attemptId: string) {
    const [found] = await tx
      .select({ attempt: storyAttempt, step: storyStep })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(
        and(eq(storyAttempt.id, attemptId), eq(storyStep.storyId, storyId)),
      );
    return found;
  }

  async findNumbered(
    tx: Tx,
    stepId: string,
    number: number,
  ): Promise<{ readonly id: string } | undefined> {
    const [attempt] = await tx
      .select({ id: storyAttempt.id })
      .from(storyAttempt)
      .where(
        and(eq(storyAttempt.stepId, stepId), eq(storyAttempt.number, number)),
      );
    return attempt;
  }

  /** A new attempt, admitted and waiting for the Worker. */
  async saveAttempt(
    tx: Tx,
    attempt: Omit<typeof storyAttempt.$inferInsert, 'state'>,
  ): Promise<void> {
    await tx.insert(storyAttempt).values({ ...attempt, state: 'admitted' });
  }
}
