import type { AttemptEndReport } from './attempt-end.types.js';
import type {
  BoundExecution,
  ExecutionAnswer,
  IllustrationStart,
  StoryHost,
  StoryListener,
} from './story-host.types.js';

/** How long making a report may take; a slow read or sink is left behind (SP-327). */
const REPORT_WAIT_MS = 5_000;

/** Everything Story Play asks of the application around it. */
export class StoryHostClient {
  constructor(
    private readonly host: StoryHost,
    private readonly listeners: readonly StoryListener[],
  ) {}

  /** Never fails: the attempt is saved, and recovery starts one whose start was lost (SP-50). */
  async launchAttempt(
    storyId: string,
    attemptId: string,
    actorId: string,
  ): Promise<void> {
    try {
      await this.startAttempt(attemptId, actorId);
    } catch (error) {
      console.error(`story play: attempt ${attemptId} was not started`, error);
    }
    await this.announce(storyId);
  }

  /** Never fails: a start lost after the commit leaves the illustration pending (SP-212). */
  async launchIllustration(job: IllustrationStart): Promise<void> {
    try {
      await this.startIllustration(job);
    } catch (error) {
      console.error(
        `story play: illustration ${job.illustrationId} was not started`,
        error,
      );
    }
  }

  /** For recovery, which counts a start that fails. */
  async startAttempt(attemptId: string, actorId: string): Promise<void> {
    await this.host.startAttempt(attemptId, actorId);
  }

  /** For recovery; does nothing where illustrations are not offered. */
  async startIllustration(job: IllustrationStart): Promise<void> {
    await this.host.startIllustration?.(job);
  }

  async lookupExecution(attempt: BoundExecution): Promise<ExecutionAnswer> {
    if (this.host.lookupExecution === undefined) {
      throw new Error('this host cannot look an execution up');
    }
    return await this.host.lookupExecution(attempt);
  }

  /**
   * One try of a model step: each piece is offered to the host, and the answer says whether it took
   * it. A lost preview is never evidence and never changes an attempt (SP-181).
   */
  openPreview(
    attemptId: string,
    step: number,
  ): (text: string) => Promise<boolean> {
    let write: ReturnType<NonNullable<StoryHost['preview']>> | undefined;
    return async (text) => {
      let taken = false;
      await this.tryBestEffort(async () => {
        write ??= this.host.preview?.(attemptId, step);
        if (write !== undefined) {
          await write(text);
          taken = true;
        }
      });
      return taken;
    };
  }

  /**
   * Gives the host the report that `prepare` makes; nothing is read when no host listens.
   * Nothing here can change how the attempt ended (SP-182).
   */
  async reportAttemptEnd(
    prepare: () => Promise<AttemptEndReport | undefined>,
  ): Promise<void> {
    if (this.host.attemptEnded === undefined) {
      return;
    }
    await this.tryBestEffort(() =>
      this.waitAtMost(REPORT_WAIT_MS, this.sendReport(prepare)),
    );
  }

  /** For a participant's own command: a notice that fails is logged (SP-180). */
  async announce(storyId: string): Promise<void> {
    try {
      await this.tell(storyId);
    } catch (error) {
      console.error(`story play: story ${storyId} was not announced`, error);
    }
  }

  /** For the Worker's writes, whose host logs a notice that fails itself (SP-180). */
  async announceSilently(storyId: string): Promise<void> {
    await this.tryBestEffort(() => this.tell(storyId));
  }

  /** Every notice reaches this process's listeners first, then the host (SP-180). */
  private async tell(storyId: string): Promise<void> {
    for (const listener of this.listeners) {
      listener.announce(storyId);
    }
    await this.host.notify(storyId);
  }

  private async sendReport(
    prepare: () => Promise<AttemptEndReport | undefined>,
  ): Promise<void> {
    const report = await prepare();
    if (report !== undefined) {
      await this.host.attemptEnded?.(report);
    }
  }

  private async waitAtMost(ms: number, work: Promise<void>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    });
    try {
      await Promise.race([work, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async tryBestEffort(
    report: () => void | Promise<void>,
  ): Promise<void> {
    try {
      await report();
    } catch {
      // A lost report is never evidence and never changes an attempt.
    }
  }
}
