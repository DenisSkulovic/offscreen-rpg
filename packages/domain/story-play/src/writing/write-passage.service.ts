import { composeAgent } from '@offscreen/agents/composition';
import type { PlannedSpan } from '@offscreen/observability/planned-span';
import { AttemptCancellation } from '../attempts/attempt-cancellation.state.js';
import type { AttemptService } from '../attempts/attempt.service.js';
import type { AttemptExecution } from '../attempts/attempt.types.js';
import type { FailureReason } from '../schemas/shapes.schema.js';
import type { CallTally } from '../story/attempt-end.types.js';
import type { RunningAttempt } from '../story/running-attempt.types.js';
import type { BriefedToolContext } from '../tools/story-tool.types.js';
import { AttemptTraceState, type RunEnd } from './attempt-trace.state.js';
import type { BriefingService } from './briefing/briefing.service.js';
import type { Briefing } from './briefing/briefing.types.js';
import type { PublicationService } from './publication/publication.service.js';
import type { ModelStepService } from './turn/model-step/model-step.service.js';
import type { StorytellerTurnService } from './turn/storyteller-turn.service.js';
import type {
  BoundTools,
  ToolCallService,
} from './turn/tool-calls/tool-call.service.js';
import { calculateTurnLimits } from './turn/turn.rules.js';
import type {
  FinishedTurn,
  PreparedTurn,
  TurnSteps,
} from './turn/turn.types.js';

const TOOL_VERSION = '1.0.0';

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

/** An end, with what the turn's span says beyond it (SP-223). */
type TracedEnd = RunEnd & {
  readonly end: AttemptEnd;
  readonly foundEnded?: true | undefined;
};

/** An attempt whose turn can be taken: the turn as plain data, and what its steps work with here. */
interface PreparedAttempt {
  readonly attempt: RunningAttempt;
  readonly turn: PreparedTurn;
  readonly scope: BriefedToolContext;
  readonly bound: BoundTools;
  readonly cancellation: AttemptCancellation;
  readonly span: PlannedSpan;
}

type Preparation =
  | { readonly kind: 'end'; readonly end: AttemptEnd }
  | ({ readonly kind: 'turn' } & PreparedAttempt);

/** What finishes an attempt: how its turn ended, and the span planned for it. */
export interface FinishInput extends AttemptExecution {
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
      'bind' | 'bindWas' | 'answerCall'
    >,
    private readonly modelStep: Pick<
      ModelStepService,
      'requireWriter' | 'generate' | 'generateWas'
    >,
    private readonly publication: Pick<PublicationService, 'publish'>,
    private readonly turn: Pick<StorytellerTurnService, 'conduct'>,
  ) {}

  /** May be called again for the same attempt: it continues, or publishes what was already sealed (SP-50). */
  async write(run: AttemptRun): Promise<AttemptEnd> {
    const prepared = await this.prepareWas(run);
    if (prepared.kind === 'end') {
      return prepared.end;
    }
    const steps = this.stepsOf(prepared);
    const finished = await this.turn.conduct(prepared.turn, steps);
    // A run stopped from outside records no end of its turn and publishes nothing (SP-64).
    prepared.cancellation.throwIfStoppedFromOutside();
    return await this.finishWas(prepared, finished);
  }

  async prepare(
    _execution: AttemptExecution,
    _signal: AbortSignal,
  ): Promise<Preparation> {
    return await Promise.reject(new Error('not built'));
  }

  async finish(_input: FinishInput): Promise<AttemptEnd> {
    return await Promise.reject(new Error('not built'));
  }

  private async prepareWas({
    attemptId,
    executionRef,
    signal,
  }: AttemptRun): Promise<Preparation> {
    const begun = await this.attempts.begin(
      { attemptId, executionRef },
      (mode) => {
        this.modelStep.requireWriter(mode);
      },
    );
    if (begun.kind === 'other') {
      const run = { attemptId, executionRef };
      return {
        kind: 'end',
        end: await this.finishEarlierRun(run, begun.state),
      };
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
    const bound = await this.toolCalls.bindWas({
      ...scope,
      attempt,
      signal: cancellation.signal,
    });
    const briefing = await this.briefing.compose(attempt);
    const turn = this.composeTurn(attempt, bound, briefing);
    return {
      kind: 'turn',
      attempt,
      turn,
      scope,
      bound,
      cancellation,
      span,
    };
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
    { bindings }: BoundTools,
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

  /** The model step and the tool call of this attempt, each under the turn's span (SP-253). */
  private stepsOf({
    attempt,
    scope,
    bound,
    cancellation,
    span,
  }: PreparedAttempt): TurnSteps {
    const trace = new AttemptTraceState(attempt);
    const asking = { attempt, cancellation, scope };
    return {
      generate: (request) =>
        trace.under(span, () => this.modelStep.generateWas(asking, request)),
      invokeTool: (call, filesRead) =>
        trace.under(span, async () => ({
          ...(await bound.invoke(call, { cancellation, filesRead })),
          withdrawn: cancellation.wasStopped,
        })),
      isCancelled: () => cancellation.isCancelled,
    };
  }

  private async finishWas(
    { attempt, span }: PreparedAttempt,
    finished: FinishedTurn,
  ): Promise<AttemptEnd> {
    const trace = new AttemptTraceState(attempt);
    const { tally, turnCode, refused } = finished;
    const ended = await trace.under(span, () =>
      finished.kind === 'sealed'
        ? this.publish(attempt, tally)
        : this.recordFailure(attempt, finished.reason, tally),
    );
    this.writeSpan(trace, span, { ...ended, turnCode }, refused);
    return ended.end;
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

  /** An attempt already sealed or published is published once, or answers its passage (SP-82, SP-175). */
  private async finishEarlierRun(
    run: Pick<AttemptRun, 'attemptId' | 'executionRef'>,
    state: string,
  ): Promise<AttemptEnd> {
    if (state !== 'sealed' && state !== 'published') {
      return { state: 'left', reason: state };
    }
    const { end } = await this.publish(run);
    return end;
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
