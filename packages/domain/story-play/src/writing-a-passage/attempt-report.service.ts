import type { AttemptEndReport, CallTally } from '../attempt-end.types.js';
import { bestEffort } from '../inspection/index.js';
import type { AttemptOperationService } from '../spending/attempt-operation.service.js';
import { calculateAttemptTotals } from './attempt-report.rules.js';
import type { AttemptRunRepository } from './attempt-run.repository.js';

/** How long making a report may take; a slow read or sink is left behind (SP-227). */
const REPORT_WAIT_MS = 5_000;

/** Who the host wants told that an attempt reached an end (SP-224). */
export type AttemptEndSink = (report: AttemptEndReport) => void | Promise<void>;

/** How an attempt ended, and the tool calls of its run where the run that ended it made them. */
type AttemptEnding = Pick<AttemptEndReport, 'outcome' | 'reason'> & {
  readonly tally?: Readonly<CallTally> | undefined;
};

/** Tells the story's readers and the host that an attempt ended. Nothing here can change how it ended (SP-182). */
export class AttemptReportService {
  constructor(
    private readonly attempts: AttemptRunRepository,
    private readonly operations: AttemptOperationService,
    private readonly notify: (storyId: string) => void | Promise<void>,
    private readonly attemptEnded: AttemptEndSink | undefined,
  ) {}

  /** The readers read the story again; a lost notice is only a lost hint to do so (SP-180). */
  async announce(storyId: string): Promise<void> {
    await bestEffort(() => this.notify(storyId));
  }

  /** The host gets identities and codes, never content (SP-224). */
  async reportEnd(attemptId: string, ending: AttemptEnding): Promise<void> {
    const { attemptEnded } = this;
    if (attemptEnded === undefined) {
      return;
    }
    await bestEffort(() =>
      this.waitAtMost(
        REPORT_WAIT_MS,
        this.sendReport(attemptId, ending, attemptEnded),
      ),
    );
  }

  private async sendReport(
    attemptId: string,
    { outcome, reason, tally }: AttemptEnding,
    attemptEnded: AttemptEndSink,
  ): Promise<void> {
    const found = await this.attempts.find(attemptId);
    if (found === undefined) {
      return;
    }
    const { attempt, step } = found;
    const operation = await this.operations.read(
      attemptId,
      attempt.operationId,
    );
    await attemptEnded({
      storyId: step.storyId,
      attemptId,
      stepKind: step.kind === 'opening' ? 'opening' : 'continuation',
      mode: operation.mode,
      outcome,
      ...(reason !== undefined && { reason }),
      ...calculateAttemptTotals(operation.attempts),
      ...tally,
    });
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
}
