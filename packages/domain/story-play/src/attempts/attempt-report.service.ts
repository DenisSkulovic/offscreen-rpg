import type { SpendingService } from '../spending/spending.service.js';
import type { AttemptEndReport } from '../story/attempt-end.types.js';
import type { StoryHostClient } from '../story/story-host.client.js';
import { describeAttemptEnd } from './attempt-report.rules.js';
import type { AttemptRepository } from './attempt.repository.js';
import type { AttemptEnding } from './attempt.types.js';

/** The report of an attempt's end: read once the end has committed, and given to the host (SP-224). */
export class AttemptReportService {
  constructor(
    private readonly records: Pick<AttemptRepository, 'find'>,
    private readonly spending: Pick<SpendingService, 'readOperation'>,
    private readonly host: Pick<StoryHostClient, 'reportAttemptEnd'>,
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
    return describeAttemptEnd(found, operation, ending);
  }
}
