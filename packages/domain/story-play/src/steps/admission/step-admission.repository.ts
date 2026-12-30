import { and, asc, desc, eq, max } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { ConfigurationCapture } from '@offscreen/stories';
import {
  storyAttempt,
  storyChoice,
  storyPassage,
  storySetting,
  storyStep,
} from '../../db/tables/progression.table.js';
import { storySetup } from '../../db/tables/setup.table.js';
import type { StorySetting } from '../../story/story-setting.repository.js';
import { toStepCapture } from './step-capture.mapper.js';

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

  /** The opening step of a story: the one that the story begins with. */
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

  /** The highest setup number of the story, 0 before its first setup step. */
  async findLatestSetupNumber(tx: Tx, storyId: string): Promise<number> {
    const [latest] = await tx
      .select({ number: max(storyStep.setupNumber) })
      .from(storyStep)
      .where(eq(storyStep.storyId, storyId));
    return latest?.number ?? 0;
  }

  async saveSetupStep(
    tx: Tx,
    step: {
      stepId: string;
      storyId: string;
      number: number;
      configuration: ConfigurationCapture;
    },
  ): Promise<void> {
    await tx.insert(storyStep).values({
      id: step.stepId,
      storyId: step.storyId,
      base: 0,
      kind: 'setup',
      setupNumber: step.number,
      configurationRevision: step.configuration.configurationRevision,
      capture: toStepCapture(step.configuration),
    });
  }

  async findOpeningStep(tx: Tx, storyId: string) {
    const [step] = await tx
      .select()
      .from(storyStep)
      .where(
        and(
          eq(storyStep.storyId, storyId),
          eq(storyStep.base, 0),
          eq(storyStep.kind, 'opening'),
        ),
      );
    return step;
  }

  /** The step the start made: setup 1 or, of a story begun without a setup, its opening. */
  async findStartedStep(tx: Tx, storyId: string) {
    const [step] = await tx
      .select({ id: storyStep.id })
      .from(storyStep)
      .where(and(eq(storyStep.storyId, storyId), eq(storyStep.base, 0)))
      // The opening, which has no setup number, stands after the setups.
      .orderBy(asc(storyStep.setupNumber))
      .limit(1);
    return step;
  }

  /** The current setup: the latest published, with the revision its step was written with. */
  async findCurrentSetup(tx: Tx, storyId: string) {
    const [current] = await tx
      .select({
        number: storySetup.number,
        writtenRevision: storyStep.configurationRevision,
        keptForRevision: storySetup.keptForRevision,
      })
      .from(storySetup)
      .innerJoin(
        storyStep,
        and(
          eq(storyStep.storyId, storySetup.storyId),
          eq(storyStep.setupNumber, storySetup.number),
        ),
      )
      .where(eq(storySetup.storyId, storyId))
      .orderBy(desc(storySetup.number))
      .limit(1);
    return current;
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

  /** A new attempt, admitted and waiting for the Worker; its turn is opened before it (SP-205). */
  async saveAttempt(
    tx: Tx,
    attempt: Omit<typeof storyAttempt.$inferInsert, 'state'>,
  ): Promise<void> {
    await tx.insert(storyAttempt).values({ ...attempt, state: 'admitted' });
  }
}
