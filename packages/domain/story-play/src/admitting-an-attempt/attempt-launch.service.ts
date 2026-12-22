/** Sends an attempt to the Worker once its transaction has committed. */
export class AttemptLaunchService {
  constructor(
    private readonly startAttempt: (attemptId: string) => Promise<void>,
    private readonly notify: (storyId: string) => void | Promise<void>,
  ) {}

  /** Never fails: the attempt is saved, and recovery starts one whose start was lost (SP-50). */
  async launch(storyId: string, attemptId: string): Promise<void> {
    try {
      await this.startAttempt(attemptId);
    } catch (error) {
      console.error(`story play: attempt ${attemptId} was not started`, error);
    }
    await this.announce(storyId);
  }

  /** Tells the readers that the story changed; a lost notice is only a lost hint to refresh (SP-180). */
  async announce(storyId: string): Promise<void> {
    try {
      await this.notify(storyId);
    } catch (error) {
      console.error(`story play: story ${storyId} was not announced`, error);
    }
  }
}
