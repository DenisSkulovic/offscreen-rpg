import type { ChangeNoticeService } from '../progress/change-notice.service.js';

/** Sends an attempt to the Worker once its transaction has committed. */
export class AttemptLaunchService {
  constructor(
    private readonly startAttempt: (attemptId: string) => Promise<void>,
    private readonly notices: ChangeNoticeService,
  ) {}

  /** Never fails: the attempt is saved, and recovery starts one whose start was lost (SP-50). */
  async launch(storyId: string, attemptId: string): Promise<void> {
    try {
      await this.startAttempt(attemptId);
    } catch (error) {
      console.error(`story play: attempt ${attemptId} was not started`, error);
    }
    await this.notices.announce(storyId);
  }
}
