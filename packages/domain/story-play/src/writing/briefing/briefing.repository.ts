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

  /** The Library edition a passage was published with. */
  async findPassageEdition(
    storyId: string,
    number: number,
  ): Promise<number | null | undefined> {
    const [passage] = await this.db
      .select({ edition: storyPassage.libraryEdition })
      .from(storyPassage)
      .where(
        and(eq(storyPassage.storyId, storyId), eq(storyPassage.number, number)),
      );
    return passage?.edition;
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
