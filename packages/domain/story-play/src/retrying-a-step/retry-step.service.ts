import type { AttemptLaunchService } from '../admitting-an-attempt/attempt-launch.service.js';
import { retryInputSchema } from '../schemas/shapes.js';
import type { SpendingService } from '../spending/spending.service.js';
import type { StoryAccessService } from '../story-access/story-access.service.js';
import type { Actor, Result } from '../story-play.types.js';
import type {
  NextAttempt,
  NextAttemptService,
} from './next-attempt.service.js';

/** Lets a participant have a failed step written again, by a new attempt. */
export class RetryStepService {
  constructor(
    private readonly spending: SpendingService,
    private readonly access: Pick<StoryAccessService, 'lockForPlay'>,
    private readonly nextAttempts: Pick<NextAttemptService, 'admitAfter'>,
    private readonly launcher: Pick<AttemptLaunchService, 'launch'>,
  ) {}

  async retry(actor: Actor, request: unknown): Promise<Result<NextAttempt>> {
    const parsed = retryInputSchema.safeParse(request);
    if (!parsed.success) {
      return { refused: 'invalid_input' };
    }
    const failed = parsed.data;

    const next = await this.spending.inTransaction(async (funding) => {
      await this.access.lockForPlay(funding.tx, actor, failed.storyId);
      return await this.nextAttempts.admitAfter(funding, actor, failed);
    });
    if ('refused' in next) {
      return next;
    }

    if (!next.replayed) {
      await this.launcher.launch(failed.storyId, next.attemptId);
    }
    return next;
  }
}
