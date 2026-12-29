import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  NON_FINAL_ATTEMPT_STATES,
  storyAttempt,
  storySetup,
  storyStep,
} from '../db/tables/progression.table.js';

/** The setups and setup steps of a story, as the commands before it begins read them. */
export class SetupRepository {
  /** None when the story has no such setup step. */
  async findStepNumber(
    tx: Tx,
    storyId: string,
    stepId: string,
  ): Promise<number | undefined> {
    const [step] = await tx
      .select({ number: storyStep.setupNumber })
      .from(storyStep)
      .where(and(eq(storyStep.storyId, storyId), eq(storyStep.id, stepId)));
    return step?.number ?? undefined;
  }

  async findStepId(
    tx: Tx,
    storyId: string,
    number: number,
  ): Promise<string | undefined> {
    const [step] = await tx
      .select({ id: storyStep.id })
      .from(storyStep)
      .where(
        and(eq(storyStep.storyId, storyId), eq(storyStep.setupNumber, number)),
      );
    return step?.id;
  }

  /** Whether an attempt at a setup step has not ended. */
  async isBeingWritten(tx: Tx, storyId: string): Promise<boolean> {
    const running = await tx
      .select({ id: storyAttempt.id })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(
        and(
          eq(storyStep.storyId, storyId),
          eq(storyStep.kind, 'setup'),
          inArray(storyAttempt.state, [...NON_FINAL_ATTEMPT_STATES]),
        ),
      )
      .limit(1);
    return running.length > 0;
  }

  /** The current setup: the latest published, with the revision its step was written with. */
  async findCurrent(tx: Tx, storyId: string) {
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

  /** Null for a setup that was never kept, none for a number without a setup. */
  async findKeptRevision(
    tx: Tx,
    storyId: string,
    number: number,
  ): Promise<number | null | undefined> {
    const [setup] = await tx
      .select({ revision: storySetup.keptForRevision })
      .from(storySetup)
      .where(
        and(eq(storySetup.storyId, storyId), eq(storySetup.number, number)),
      );
    return setup?.revision;
  }

  async saveKeptRevision(
    tx: Tx,
    storyId: string,
    number: number,
    revision: number,
  ): Promise<void> {
    await tx
      .update(storySetup)
      .set({ keptForRevision: revision })
      .where(
        and(eq(storySetup.storyId, storyId), eq(storySetup.number, number)),
      );
  }
}
