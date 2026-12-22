import type { Tx } from '@offscreen/db';
import { storyAttempt } from '../db/tables/progression.js';

/** The attempts to write a step. */
export class AttemptRepository {
  /** A new attempt, admitted and waiting for the Worker. */
  async saveAdmitted(
    tx: Tx,
    attempt: Omit<typeof storyAttempt.$inferInsert, 'state'>,
  ): Promise<void> {
    await tx.insert(storyAttempt).values({ ...attempt, state: 'admitted' });
  }
}
