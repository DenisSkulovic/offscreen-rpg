import { and, asc, desc, eq, isNull, lt, ne } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { createTextStore } from '@offscreen/text-versioning/store';
import {
  storyAttempt,
  storyChoice,
  storyPassage,
  storySetting,
  storyStep,
} from '../db/tables/progression.table.js';
import { storyToolCall } from '../db/tables/record.table.js';
import type { Mode } from '../story/story-play.types.js';
import type { TextRead } from '../story/stored-text.rules.js';
import type { PassageRow } from './story-view.mapper.js';

/** The selects of the story view, lists, passages and a start's state, with their texts. */
export class StoryReadingRepository {
  constructor(
    private readonly texts: Pick<
      ReturnType<typeof createTextStore>,
      'readTexts'
    >,
  ) {}

  async readTexts(
    tx: Tx,
    storyId: string,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, TextRead>> {
    const read = await this.texts.readTexts(tx, storyId, ids);
    return new Map(read.map((entry) => [entry.id, entry]));
  }

  /** The mode of a story that was started; one without a setting is a defect. */
  async readMode(tx: Tx, storyId: string): Promise<Mode> {
    const [row] = await tx
      .select({ mode: storySetting.mode })
      .from(storySetting)
      .where(eq(storySetting.storyId, storyId));
    if (row === undefined) {
      throw new Error(`story ${storyId} has no setting`);
    }
    return row.mode === 'live' ? 'live' : 'scripted';
  }

  async findOpeningStep(tx: Tx, storyId: string) {
    const [step] = await tx
      .select()
      .from(storyStep)
      .where(and(eq(storyStep.storyId, storyId), eq(storyStep.base, 0)));
    return step;
  }

  /** The story's unpublished step, if one exists. */
  async findPendingStep(tx: Tx, storyId: string) {
    const [pending] = await tx
      .select()
      .from(storyStep)
      .where(
        and(eq(storyStep.storyId, storyId), isNull(storyStep.publishedPassage)),
      )
      .orderBy(desc(storyStep.base))
      .limit(1);
    return pending;
  }

  async findStepCapture(tx: Tx, stepId: string): Promise<unknown> {
    const [step] = await tx
      .select({ capture: storyStep.capture })
      .from(storyStep)
      .where(eq(storyStep.id, stepId));
    return step?.capture;
  }

  async findLatestAttempt(tx: Tx, stepId: string) {
    const [attempt] = await tx
      .select()
      .from(storyAttempt)
      .where(eq(storyAttempt.stepId, stepId))
      .orderBy(desc(storyAttempt.number))
      .limit(1);
    return attempt;
  }

  /** SP-92: the tools the attempt's committed call records show, in the order they were recorded. */
  async listRecordedCalls(tx: Tx, attemptId: string): Promise<string[]> {
    const rows = await tx
      .select({ tool: storyToolCall.tool })
      .from(storyToolCall)
      .where(
        and(
          eq(storyToolCall.attemptId, attemptId),
          ne(storyToolCall.state, 'not_invoked'),
        ),
      )
      .orderBy(asc(storyToolCall.sequence));
    return rows.map((r) => r.tool);
  }

  async findLatestPassage(
    tx: Tx,
    storyId: string,
  ): Promise<PassageRow | undefined> {
    const [latest] = await tx
      .select()
      .from(storyPassage)
      .where(eq(storyPassage.storyId, storyId))
      .orderBy(desc(storyPassage.number))
      .limit(1);
    return latest;
  }

  async findPassage(
    tx: Tx,
    storyId: string,
    number: number,
  ): Promise<PassageRow | undefined> {
    const [row] = await tx
      .select()
      .from(storyPassage)
      .where(
        and(eq(storyPassage.storyId, storyId), eq(storyPassage.number, number)),
      );
    return row;
  }

  /** The newest passages first, those before `before` when it is given. */
  async listPassages(
    tx: Tx,
    storyId: string,
    before: number | undefined,
    limit: number,
  ): Promise<PassageRow[]> {
    return await tx
      .select()
      .from(storyPassage)
      .where(
        and(
          eq(storyPassage.storyId, storyId),
          before === undefined ? undefined : lt(storyPassage.number, before),
        ),
      )
      .orderBy(desc(storyPassage.number))
      .limit(limit);
  }

  async findChosenOption(
    tx: Tx,
    storyId: string,
    passage: number,
  ): Promise<number | undefined> {
    const [choice] = await tx
      .select({ option: storyChoice.option })
      .from(storyChoice)
      .where(
        and(eq(storyChoice.storyId, storyId), eq(storyChoice.passage, passage)),
      );
    return choice?.option;
  }
}
