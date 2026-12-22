import { and, desc, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { ConfigurationCapture } from '@offscreen/stories';
import { toStepCapture } from '../admitting-an-attempt/step-capture.mapper.js';
import {
  storyChoice,
  storyPassage,
  storyStep,
} from '../db/tables/progression.js';

/** The choice made on each passage of a story, and the step it leads to. */
export class ChoiceRepository {
  async find(tx: Tx, storyId: string, passage: number) {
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
  async save(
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
}
