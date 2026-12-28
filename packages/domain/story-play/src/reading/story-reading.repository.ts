import { and, asc, desc, eq, inArray, isNull, lt, ne } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  storyAttempt,
  storyChoice,
  storyPassage,
  storySetting,
  storySetup,
  storyStep,
} from '../db/tables/progression.table.js';
import { agentToolCall } from '@offscreen/agents/db';
import type { OpeningRow, PassageRow } from './story-view.mapper.js';

/** The selects of the story view, lists, passages and a start's state. */
export class StoryReadingRepository {
  /** The opening step of each story, with its latest attempt while no passage is published from it. */
  async listOpenings(
    tx: Tx,
    storyIds: readonly string[],
  ): Promise<OpeningRow[]> {
    return await tx
      .selectDistinctOn([storyStep.storyId], {
        storyId: storyStep.storyId,
        capture: storyStep.capture,
        publishedPassage: storyStep.publishedPassage,
        mode: storySetting.mode,
        attempt: {
          id: storyAttempt.id,
          state: storyAttempt.state,
          failureReason: storyAttempt.failureReason,
        },
      })
      .from(storyStep)
      .innerJoin(storySetting, eq(storySetting.storyId, storyStep.storyId))
      .leftJoin(
        storyAttempt,
        and(
          eq(storyAttempt.stepId, storyStep.id),
          isNull(storyStep.publishedPassage),
        ),
      )
      .where(
        and(
          inArray(storyStep.storyId, [...storyIds]),
          eq(storyStep.base, 0),
          eq(storyStep.kind, 'opening'),
        ),
      )
      .orderBy(storyStep.storyId, desc(storyAttempt.number));
  }

  /**
   * The story's latest step: a continuation, else the opening, else the setup with the highest
   * number. `setup` is the number of its published setup, null while there is none.
   */
  async findLatestStep(tx: Tx, storyId: string) {
    const [latest] = await tx
      .select({ step: storyStep, setup: storySetup.number })
      .from(storyStep)
      .leftJoin(
        storySetup,
        and(
          eq(storySetup.storyId, storyStep.storyId),
          eq(storySetup.number, storyStep.setupNumber),
        ),
      )
      .where(eq(storyStep.storyId, storyId))
      // Descending puts the opening, which has no setup number, above the setups.
      .orderBy(desc(storyStep.base), desc(storyStep.setupNumber))
      .limit(1);
    return latest;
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
      .select({ tool: agentToolCall.tool })
      .from(agentToolCall)
      .where(
        and(
          eq(agentToolCall.turnId, attemptId),
          ne(agentToolCall.state, 'not_invoked'),
        ),
      )
      .orderBy(asc(agentToolCall.sequence));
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
