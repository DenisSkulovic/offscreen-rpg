import { and, desc, eq } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import {
  storyChoice,
  storyPassage,
  storyStep,
} from '../../db/tables/progression.table.js';

/** What a briefing is composed from: the step, and the passage and choice it continues from. */
export class BriefingRepository {
  constructor(private readonly db: Db) {}

  async findStep(stepId: string) {
    const [step] = await this.db
      .select({
        base: storyStep.base,
        capture: storyStep.capture,
        revision: storyStep.configurationRevision,
      })
      .from(storyStep)
      .where(eq(storyStep.id, stepId));
    return step;
  }

  async findLatestPassage(storyId: string) {
    const [latest] = await this.db
      .select()
      .from(storyPassage)
      .where(eq(storyPassage.storyId, storyId))
      .orderBy(desc(storyPassage.number))
      .limit(1);
    return latest;
  }

  /** The option chosen at a passage, by its position. */
  async findChoice(
    storyId: string,
    passage: number,
  ): Promise<number | undefined> {
    const [choice] = await this.db
      .select({ option: storyChoice.option })
      .from(storyChoice)
      .where(
        and(eq(storyChoice.storyId, storyId), eq(storyChoice.passage, passage)),
      );
    return choice?.option;
  }
}
