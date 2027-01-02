import { metrics } from '@opentelemetry/api';
import type { SpendingService } from '../spending/spending.service.js';
import type {
  AttemptEndReport,
  AttemptRecord,
} from '../story/attempt-end.types.js';
import type { StoryHostClient } from '../story/story-host.client.js';
import { describeAttemptEnd } from './attempt-report.rules.js';
import type { AttemptTraceService } from './attempt-trace.service.js';
import type { AttemptRepository } from './attempt.repository.js';
import type { AttemptEnding, EndedRecords } from './attempt.types.js';

/** In seconds: from an attempt that is refused at once to one that runs into its deadline. */
const DURATION_BOUNDARIES = [1, 2.5, 5, 10, 20, 30, 60, 120, 300, 600];

/** What the host is told of an attempt's end, read once that has committed: its report, which is measured (SP-224), and its trace (SP-481). */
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
    /** None where the process has no writer routes: it makes no trace (SP-492). */
    private readonly trace: Pick<AttemptTraceService, 'trace'> | undefined,
    private readonly host: Pick<StoryHostClient, 'reportAttemptEnd'>,
    private readonly clock: () => Date,
  ) {}

  /** What cannot be made or taken changes nothing of the end (SP-182, SP-327, SP-484). */
  async report(attemptId: string, ending: AttemptEnding): Promise<void> {
    let reading: Promise<EndedRecords | undefined> | undefined;
    const read = () => (reading ??= this.read(attemptId));
    await this.host.reportAttemptEnd({
      report: async () => this.makeReport(await read(), ending),
      record: async () => await this.makeTrace(await read(), ending),
    });
  }

  private async read(attemptId: string): Promise<EndedRecords | undefined> {
    const found = await this.records.find(attemptId);
    if (found === undefined) {
      return undefined;
    }
    const { operationId } = found.attempt;
    const operation = await this.spending.readOperation(attemptId, operationId);
    return { ...found, operation };
  }

  private makeReport(
    ended: EndedRecords | undefined,
    ending: AttemptEnding,
  ): AttemptEndReport | undefined {
    if (ended === undefined) {
      return undefined;
    }
    const report = describeAttemptEnd(ended, ended.operation, ending);
    this.measure(report, ended.attempt.startedAt);
    return report;
  }

  private async makeTrace(
    ended: EndedRecords | undefined,
    ending: AttemptEnding,
  ): Promise<AttemptRecord | undefined> {
    return ended && (await this.trace?.trace(ended, ending));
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
