import {
  composeAgent,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import type { PlannedSpan } from '@offscreen/observability/planned-span';
import { AttemptCancellation } from '../attempts/attempt-cancellation.state.js';
import type { AttemptService } from '../attempts/attempt.service.js';
import type { AttemptExecution } from '../attempts/attempt.types.js';
import type { FailureReason } from '../schemas/shapes.schema.js';
import type { CallTally } from '../story/attempt-end.types.js';
import type { RunningAttempt } from '../story/running-attempt.types.js';
import type { Mode } from '../story/story-play.types.js';
import type { BriefedToolContext } from '../tools/story-tool.types.js';
import { AttemptTraceState, type RunEnd } from './attempt-trace.state.js';
import type { BriefingService } from './briefing/briefing.service.js';
import type { Briefing } from './briefing/briefing.types.js';
import type { PublicationService } from './publication/publication.service.js';
import type { ModelStepService } from './turn/model-step/model-step.service.js';
import type { ToolCallService } from './turn/tool-calls/tool-call.service.js';
import { calculateTurnLimits } from './turn/turn.rules.js';
import type { FinishedTurn, PreparedTurn } from './turn/turn.types.js';

const TOOL_VERSION = '1.0.0';

export type AttemptEnd =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'failed' }
  /** Not ended here: another execution owns the attempt, or recovery finishes it. */
  | { readonly state: 'left'; readonly reason: string };

/** An end, with what the turn's span says beyond it (SP-223). */
type TracedEnd = RunEnd & {
  readonly end: AttemptEnd;
  readonly foundEnded?: true | undefined;
};

/** An end already, or a turn to take: plain data that every part of the attempt is given. */
export type Preparation =
  | { readonly kind: 'end'; readonly end: AttemptEnd }
  | {
      readonly kind: 'turn';
      readonly turn: PreparedTurn;
      readonly scope: BriefedToolContext;
      readonly span: PlannedSpan;
    };

/** What finishes an attempt: how its turn ended, and the span planned for it. */
export interface FinishInput extends AttemptExecution {
  readonly mode: Mode;
  readonly span: PlannedSpan;
  readonly finished: FinishedTurn;
}

/** The two ends of writing a passage: the Storyteller's turn is prepared, and what it submits is published. */
export class WritePassageService {
  constructor(
    private readonly attempts: Pick<
      AttemptService,
      'begin' | 'readOwned' | 'stopIfWithdrawn' | 'fail'
    >,
    private readonly briefing: Pick<
      BriefingService,
      'matchesAdmitted' | 'readToolScope' | 'compose'
    >,
    private readonly toolCalls: Pick<
      ToolCallService,
      'bind' | 'recordNotInvoked'
    >,
    private readonly modelStep: Pick<ModelStepService, 'requireWriter'>,
    private readonly publication: Pick<PublicationService, 'publish'>,
  ) {}

  /** Begins the attempt and answers what its turn is conducted from, or its end (SP-245). */
  async prepare(
    execution: AttemptExecution,
    signal: AbortSignal,
  ): Promise<Preparation> {
    const begun = await this.attempts.begin(execution, (mode) => {
      this.modelStep.requireWriter(mode);
    });
    // Another execution's attempt is left to it, and a sealed one that was left to recovery.
    if (begun.kind === 'other') {
      return { kind: 'end', end: { state: 'left', reason: begun.state } };
    }
    const { attempt } = begun;
    const trace = new AttemptTraceState(attempt);
    const span = trace.plan();
    if (!(await this.briefing.matchesAdmitted(attempt))) {
      return await this.endUnprepared(attempt, span, 'model_failure');
    }
    const cancellation = new AttemptCancellation(signal);
    // A cancelled attempt reads nothing and sends nothing; erased content cannot be read (SP-64, SP-131).
    await this.attempts.stopIfWithdrawn(attempt, cancellation);
    if (cancellation.wasStopped) {
      return await this.endUnprepared(attempt, span, 'cancelled');
    }
    cancellation.throwIfStoppedFromOutside();
    const scope = await this.briefing.readToolScope(attempt);
    const bindings = await this.toolCalls.bind({
      ...scope,
      attempt,
      signal: cancellation.signal,
    });
    const briefing = await this.briefing.compose(attempt);
    const turn = this.composeTurn(attempt, bindings, briefing);
    return { kind: 'turn', turn, scope, span };
  }

  /**
   * Publishes what the turn sealed or records why it failed, writes its span and records the calls
   * that never ran (SP-250, SP-253).
   */
  async finish({
    attemptId,
    executionRef,
    mode,
    span,
    finished,
  }: FinishInput): Promise<AttemptEnd> {
    const attempt = await this.attempts.readOwned(
      { attemptId, executionRef },
      mode,
    );
    const trace = new AttemptTraceState(attempt);
    const { tally, turnCode, refused } = finished;
    const ended = await trace.under(span, () =>
      finished.kind === 'sealed'
        ? this.publish(attempt, tally)
        : this.recordFailure(attempt, finished.reason, tally),
    );
    this.writeSpan(trace, span, { ...ended, turnCode }, refused);
    // After the end, so that a record that fails holds no passage back; a repeated finish finds the
    // end recorded and records them then.
    await this.toolCalls.recordNotInvoked(attempt, finished.unrun);
    return ended.end;
  }

  /** An attempt that ends before it has a turn. */
  private async endUnprepared(
    attempt: RunningAttempt,
    span: PlannedSpan,
    reason: FailureReason,
  ): Promise<Preparation> {
    const trace = new AttemptTraceState(attempt);
    const ended = await trace.under(span, () =>
      this.recordFailure(attempt, reason),
    );
    this.writeSpan(trace, span, ended, []);
    return { kind: 'end', end: ended.end };
  }

  /** The tools and `submit` with as much work as the policy allows, and what is told (SP-54, SP-197, SP-245). */
  private composeTurn(
    { attemptId, startedAt }: RunningAttempt,
    bindings: readonly LocalToolBinding[],
    { instructions, userInput, limits }: Briefing,
  ): PreparedTurn {
    const composed = composeAgent({
      tools: bindings.map((binding) => ({ binding, version: TOOL_VERSION })),
      terminal: { tool: 'submit' },
      limits: { maxSteps: limits.steps, maxToolCalls: limits.toolCalls },
    });
    if (!composed.ok) {
      throw new Error(`the Storyteller does not compose: ${composed.code}`);
    }
    const deadlineAt = startedAt.getTime() + limits.deadlineMs;
    return {
      definition: { ...composed.definition, instructions },
      turn: {
        turnId: attemptId,
        userInput,
        limits: calculateTurnLimits(limits, deadlineAt),
      },
    };
  }

  /** An end that was found recorded already gets no span (SP-257). */
  private writeSpan(
    trace: AttemptTraceState,
    span: PlannedSpan,
    ended: TracedEnd,
    refused: FinishedTurn['refused'],
  ): void {
    if (ended.foundEnded !== true) {
      trace.write(span, ended, refused);
    }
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
    const { foundEnded } = publication;
    if (publication.state === 'published') {
      const end = { state: 'published', passage: publication.passage } as const;
      return { end, outcome: 'published', foundEnded };
    }
    const reason = `publication ${publication.state}`;
    const end = { state: 'left', reason } as const;
    return { end, outcome: 'left', reason, foundEnded };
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
    const { reason: recorded, foundEnded } = failed;
    const end = { state: 'failed' } as const;
    return { end, outcome: 'failed', reason: recorded, foundEnded };
  }
}
