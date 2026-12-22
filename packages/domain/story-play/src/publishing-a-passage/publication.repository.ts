import { eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { storyAttempt, storyStep } from '../db/tables/progression.js';
import { publish, type StepRow } from '../publication/publish-proposal.js';
import {
  readSealedTexts,
  type SealedTexts,
} from '../publication/sealed-texts.js';
import type { Proposal } from '../schemas/proposal.js';

/** A sealed attempt with its step, and what its publication writes. */
export class PublicationRepository {
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date,
  ) {}

  /** The attempt with its step, as committed. */
  async find(attemptId: string): Promise<StepRow | undefined> {
    const [row] = await this.db
      .select({ attempt: storyAttempt, step: storyStep })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(eq(storyAttempt.id, attemptId));
    return row;
  }

  /** The texts the proposal names, from the attempt's workspace. */
  async readTexts(
    step: StepRow['step'],
    proposal: Proposal,
  ): Promise<SealedTexts> {
    return await readSealedTexts(this.db, step, proposal);
  }

  async findStoryId(tx: Tx, attemptId: string): Promise<string | undefined> {
    const [row] = await tx
      .select({ storyId: storyStep.storyId })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(eq(storyAttempt.id, attemptId));
    return row?.storyId;
  }

  async lock(tx: Tx, attemptId: string): Promise<StepRow | undefined> {
    const [row] = await tx
      .select({ attempt: storyAttempt, step: storyStep })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(eq(storyAttempt.id, attemptId))
      .for('update', { of: storyAttempt });
    return row;
  }

  async markFenced(tx: Tx, attemptId: string): Promise<void> {
    await tx
      .update(storyAttempt)
      .set({ state: 'fenced', updatedAt: this.clock().toISOString() })
      .where(eq(storyAttempt.id, attemptId));
  }

  /** The Library edition, the passage and the attempt's end; answers the passage's number. */
  async savePassage(
    tx: Tx,
    row: StepRow,
    sealed: { readonly proposal: Proposal; readonly texts: SealedTexts },
  ): Promise<number> {
    return await publish(tx, this.clock, row, sealed);
  }
}
