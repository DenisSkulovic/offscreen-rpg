import type { Db, Tx } from '@offscreen/db';
import type { StoryAccessService } from '../story-access/story-access.service.js';
import type { AttemptCancellation } from './attempt-cancellation.state.js';
import type { AttemptRunRepository } from './attempt-run.repository.js';
import type { RunningAttempt } from './running-attempt.types.js';

/** Whether an attempt may still go on: nobody ended or cancelled it, and its participant may still play. */
export class AttemptPermissionService {
  constructor(
    private readonly db: Db,
    private readonly attempts: AttemptRunRepository,
    private readonly access: StoryAccessService,
  ) {}

  /**
   * Asked again under the story's lock as each model call is sent and settled, so that a
   * revocation or an erasure committed first is seen (SP-207).
   */
  async mayContinue(tx: Tx, attempt: RunningAttempt): Promise<boolean> {
    const progress = await this.attempts.findProgress(tx, attempt.attemptId);
    if (progress?.state !== 'running' || progress.cancelRequestedAt !== null) {
      return false;
    }
    const actor = { userId: attempt.actorId };
    return await this.access.mayPlay(tx, actor, attempt.storyId);
  }

  /** Asked between the steps of a turn: stops the turn once the attempt may not go on (SP-64, SP-131). */
  async stopIfWithdrawn(
    attempt: RunningAttempt,
    cancellation: AttemptCancellation,
  ): Promise<void> {
    if (cancellation.wasStopped) {
      return;
    }
    const allowed = await this.db.transaction((tx) =>
      this.mayContinue(tx, attempt),
    );
    if (!allowed) {
      cancellation.stop();
    }
  }
}
