import type { CallTally } from '../attempt-end.types.js';
import type { ChangeNoticeService } from '../progress/change-notice.service.js';
import type { AttemptOperationService } from '../spending/attempt-operation.service.js';
import { StoryErased } from '../text.js';
import type { AttemptReportService } from '../writing-a-passage/attempt-report.service.js';
import { PublicationCancelled } from './publish-passage.errors.js';
import {
  describeUncommitted,
  type PublishOutcome,
} from './publish-passage.rules.js';
import type {
  EndedAttempt,
  SealedAttemptService,
} from './sealed-attempt.service.js';

/** Publishes the passage a sealed attempt submitted, once (SP-80 to SP-85). */
export class PublishPassageService {
  constructor(
    private readonly operations: AttemptOperationService,
    private readonly sealed: SealedAttemptService,
    private readonly notices: ChangeNoticeService,
    private readonly reports: Pick<AttemptReportService, 'reportEnd'>,
  ) {}

  /** `tally` counts the tool calls of the run that ends here, for the report (SP-227). */
  async publish(
    attemptId: string,
    execution: string,
    tally?: Readonly<CallTally>,
  ): Promise<PublishOutcome> {
    const publication = await this.commitPublication(attemptId, execution);
    if (publication === 'cancelled') {
      return { state: 'cancelled' };
    }
    await this.tell(attemptId, publication, tally);
    return publication.outcome;
  }

  /** The proposal's texts are read and encoded first, so that this work holds no lock. */
  private async commitPublication(
    attemptId: string,
    execution: string,
  ): Promise<EndedAttempt | 'cancelled'> {
    try {
      const texts = await this.sealed.readTexts(attemptId);
      return await this.operations.inTransaction(
        (funding) => this.sealed.end(funding, attemptId, execution, texts),
        describeUncommitted,
      );
    } catch (error) {
      if (
        error instanceof PublicationCancelled ||
        error instanceof StoryErased
      ) {
        return 'cancelled';
      }
      throw error;
    }
  }

  /** A published or fenced step changes what the readers see (SP-180); its end is reported once (SP-224). */
  private async tell(
    attemptId: string,
    { outcome, storyId, endedAttempt }: EndedAttempt,
    tally: Readonly<CallTally> | undefined,
  ): Promise<void> {
    const { state } = outcome;
    if (
      storyId !== undefined &&
      (state === 'published' || state === 'fenced')
    ) {
      await this.notices.announceSilently(storyId);
    }
    if (endedAttempt) {
      await this.reports.reportEnd(
        attemptId,
        state === 'fenced'
          ? { outcome: 'failed', reason: 'cancelled', tally }
          : { outcome: 'published', tally },
      );
    }
  }
}
