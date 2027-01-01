import { metrics } from '@opentelemetry/api';
import type { SpendingService } from '../spending/spending.service.js';
import type { AttemptEndReport } from '../story/attempt-end.types.js';
import type { StoryHostClient } from '../story/story-host.client.js';
import { describeAttemptEnd } from './attempt-report.rules.js';
import type { AttemptRepository } from './attempt.repository.js';
import type { AttemptEnding } from './attempt.types.js';

/** In seconds: from an attempt that is refused at once to one that runs into its deadline. */
const DURATION_BOUNDARIES = [1, 2.5, 5, 10, 20, 30, 60, 120, 300, 600];

/** The report of an attempt's end: read once the end has committed, measured and given to the host (SP-224). */
export class AttemptReportService {
  private readonly durations = metrics
    .getMeter('offscreen.story-play')
    .createHistogram('offscreen.story.attempt.duration', {
      unit: 's',
      advice: { explicitBucketBoundaries: DURATION_BOUNDARIES },
    });

  constructor(
    private readonly records: Pick<AttemptRepository, 'find'>,
    private readonly spending: Pick<SpendingService, 'readOperation'>,
    private readonly host: Pick<StoryHostClient, 'reportAttemptEnd'>,
    private readonly clock: () => Date,
  ) {}

  /** A report that cannot be made or taken changes nothing of the end (SP-182, SP-327). */
  async report(attemptId: string, ending: AttemptEnding): Promise<void> {
    await this.host.reportAttemptEnd(() => this.read(attemptId, ending));
  }

  private async read(
    attemptId: string,
    ending: AttemptEnding,
  ): Promise<AttemptEndReport | undefined> {
    const found = await this.records.find(attemptId);
    if (found === undefined) {
      return undefined;
    }
    const { operationId } = found.attempt;
    const operation = await this.spending.readOperation(attemptId, operationId);
    const report = describeAttemptEnd(found, operation, ending);
    this.measure(report, found.attempt.startedAt);
    return report;
  }

  /** By what kind of attempt it was and how it ended, never by whose (SP-473, SP-474). */
  private measure(report: AttemptEndReport, startedAt: string | null): void {
    const started = startedAt === null ? this.clock() : new Date(startedAt);
    this.durations.record((this.clock().getTime() - started.getTime()) / 1000, {
      'offscreen.story.step.kind': report.stepKind,
      'offscreen.story.mode': report.mode,
      'offscreen.story.attempt.outcome': report.outcome,
      ...(report.reason !== undefined && {
        'offscreen.story.attempt.reason': report.reason,
      }),
    });
  }
}
