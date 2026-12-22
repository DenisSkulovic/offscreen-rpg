import type { CallTally } from '../attempt-end.types.js';
import type { FailureReason } from '../schemas/shapes.js';
import { traceRun, type RunEnd } from '../attempt/telemetry.js';
import type { PublishPassageService } from '../publishing-a-passage/publish-passage.service.js';
import type { BeginAttemptService } from './begin-attempt.service.js';
import type { FailAttemptService } from './fail-attempt.service.js';
import type { RunningAttempt } from './running-attempt.types.js';
import type { StorytellerTurnService } from './storyteller-turn.service.js';

/** An attempt to write a passage, the Workflow run that runs it and that run's cancellation. */
export interface AttemptRun {
  readonly attemptId: string;
  readonly executionRef: string;
  readonly signal: AbortSignal;
}

export type AttemptEnd =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'failed' }
  /** Not ended here: another execution owns the attempt, or recovery finishes it. */
  | { readonly state: 'left'; readonly reason: string };

/** An end, with what the run's span says beyond it (SP-223). */
type TracedEnd = RunEnd & { readonly end: AttemptEnd };

/** Writes a passage: the Storyteller takes its turn, and what it submits is published. */
export class WritePassageService {
  constructor(
    private readonly beginning: Pick<
      BeginAttemptService,
      'begin' | 'hasAdmittedConfiguration'
    >,
    private readonly storyteller: Pick<StorytellerTurnService, 'takeTurn'>,
    private readonly publishing: Pick<PublishPassageService, 'publish'>,
    private readonly failing: Pick<FailAttemptService, 'fail'>,
  ) {}

  /** May be called again for the same attempt: it continues, or publishes what was already sealed (SP-50). */
  async write(run: AttemptRun): Promise<AttemptEnd> {
    const begun = await this.beginning.begin(run.attemptId, run.executionRef);
    if (begun.kind === 'other') {
      return await this.finishEarlierRun(run, begun.state);
    }
    const { attempt } = begun;

    const traced = await traceRun(attempt, async () => {
      if (!(await this.beginning.hasAdmittedConfiguration(attempt))) {
        return await this.recordFailure(attempt, 'model_failure');
      }
      const turn = await this.storyteller.takeTurn(attempt, run.signal);
      const end =
        turn.kind === 'sealed'
          ? await this.publish(attempt, turn.tally)
          : await this.recordFailure(attempt, turn.reason, turn.tally);
      return { ...end, turnCode: turn.turnCode };
    });
    return traced.end;
  }

  /** An attempt already sealed or published is published once, or answers its passage (SP-82, SP-175). */
  private async finishEarlierRun(
    { attemptId, executionRef }: AttemptRun,
    state: string,
  ): Promise<AttemptEnd> {
    if (state !== 'sealed' && state !== 'published') {
      return { state: 'left', reason: state };
    }
    const { end } = await this.publish({ attemptId, executionRef });
    return end;
  }

  /** The end of an attempt whose passage was submitted. */
  private async publish(
    attempt: Pick<RunningAttempt, 'attemptId' | 'executionRef'>,
    tally?: Readonly<CallTally>,
  ): Promise<TracedEnd> {
    const { attemptId, executionRef } = attempt;
    const publication = await this.publishing.publish(
      attemptId,
      executionRef,
      tally,
    );
    if (publication.state === 'published') {
      const { passage } = publication;
      return { end: { state: 'published', passage }, outcome: 'published' };
    }
    const reason = `publication ${publication.state}`;
    return { end: { state: 'left', reason }, outcome: 'left', reason };
  }

  /** An attempt that is sealed after all, because only the seal's acknowledgement was lost, is published (SP-82). */
  private async recordFailure(
    attempt: RunningAttempt,
    reason: FailureReason,
    tally?: Readonly<CallTally>,
  ): Promise<TracedEnd> {
    const failed = await this.failing.fail(attempt, reason, tally);
    if (failed === 'other') {
      return await this.publish(attempt, tally);
    }
    const { reason: recorded } = failed;
    return { end: { state: 'failed' }, outcome: 'failed', reason: recorded };
  }
}
