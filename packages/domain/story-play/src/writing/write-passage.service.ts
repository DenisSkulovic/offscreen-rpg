import { AttemptCancellation } from '../attempts/attempt-cancellation.state.js';
import type { AttemptService } from '../attempts/attempt.service.js';
import type { FailureReason } from '../schemas/shapes.schema.js';
import type { CallTally } from '../story/attempt-end.types.js';
import type { RunningAttempt } from '../story/running-attempt.types.js';
import { AttemptTraceState, type RunEnd } from './attempt-trace.state.js';
import type { BriefingService } from './briefing/briefing.service.js';
import type { PublicationService } from './publication/publication.service.js';
import type { StorytellerTurnService } from './turn/storyteller-turn.service.js';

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
    private readonly attempts: Pick<
      AttemptService,
      'begin' | 'stopIfWithdrawn' | 'fail'
    >,
    private readonly briefing: Pick<
      BriefingService,
      'matchesAdmitted' | 'readToolScope' | 'compose'
    >,
    private readonly turn: Pick<
      StorytellerTurnService,
      'requireWriter' | 'bindTools' | 'takeTurn'
    >,
    private readonly publication: Pick<PublicationService, 'publish'>,
  ) {}

  /** May be called again for the same attempt: it continues, or publishes what was already sealed (SP-50). */
  async write(run: AttemptRun): Promise<AttemptEnd> {
    const { attemptId, executionRef, signal } = run;
    const begun = await this.attempts.begin(
      { attemptId, executionRef },
      (mode) => {
        this.turn.requireWriter(mode);
      },
    );
    if (begun.kind === 'other') {
      return await this.finishEarlierRun(run, begun.state);
    }
    const { attempt } = begun;
    const traced = await new AttemptTraceState(attempt).traceRun(() =>
      this.runTurn(attempt, signal),
    );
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

  private async runTurn(
    attempt: RunningAttempt,
    signal: AbortSignal,
  ): Promise<TracedEnd> {
    if (!(await this.briefing.matchesAdmitted(attempt))) {
      return await this.recordFailure(attempt, 'model_failure');
    }
    const cancellation = new AttemptCancellation(signal);
    // A cancelled attempt reads nothing and sends nothing; erased content cannot be read (SP-64, SP-131).
    await this.attempts.stopIfWithdrawn(attempt, cancellation);
    if (cancellation.isCancelled) {
      return await this.recordFailure(attempt, 'cancelled');
    }
    const scope = await this.briefing.readToolScope(attempt);
    const bound = await this.turn.bindTools(attempt, scope, cancellation);
    const briefing = await this.briefing.compose(attempt);
    const turn = await this.turn.takeTurn(
      attempt,
      bound,
      briefing,
      cancellation,
    );
    const end =
      turn.kind === 'sealed'
        ? await this.publish(attempt, turn.tally)
        : await this.recordFailure(attempt, turn.reason, turn.tally);
    return { ...end, turnCode: turn.turnCode };
  }

  /** The end of an attempt whose passage was submitted. */
  private async publish(
    attempt: Pick<RunningAttempt, 'attemptId' | 'executionRef'>,
    tally?: Readonly<CallTally>,
  ): Promise<TracedEnd> {
    const { attemptId, executionRef } = attempt;
    const publication = await this.publication.publish(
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
    const failed = await this.attempts.fail(attempt, reason, tally);
    if (failed === 'other') {
      return await this.publish(attempt, tally);
    }
    const { reason: recorded } = failed;
    return { end: { state: 'failed' }, outcome: 'failed', reason: recorded };
  }
}
