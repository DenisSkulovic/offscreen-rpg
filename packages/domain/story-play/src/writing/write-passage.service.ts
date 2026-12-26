import { composeAgent } from '@offscreen/agents/composition';
import { AttemptCancellation } from '../attempts/attempt-cancellation.state.js';
import type { AttemptService } from '../attempts/attempt.service.js';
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

/** An end, with what the run's span says beyond it (SP-223). */
type TracedEnd = RunEnd & { readonly end: AttemptEnd };

/** An attempt whose turn can be taken: the turn as plain data, and what its steps work with here. */
interface PreparedAttempt {
  readonly attempt: RunningAttempt;
  readonly turn: PreparedTurn;
  readonly scope: BriefedToolContext;
  readonly bound: BoundTools;
  readonly cancellation: AttemptCancellation;
}

type Preparation =
  | { readonly kind: 'end'; readonly ended: TracedEnd }
  | ({ readonly kind: 'turn' } & PreparedAttempt);

/** The two ends of writing a passage: the Storyteller's turn is prepared, and what it submits is published. */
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
    private readonly toolCalls: Pick<ToolCallService, 'bind'>,
    private readonly modelStep: Pick<
      ModelStepService,
      'requireWriter' | 'generate'
    >,
    private readonly publication: Pick<PublicationService, 'publish'>,
    private readonly turn: Pick<StorytellerTurnService, 'conduct'>,
  ) {}

  /** May be called again for the same attempt: it continues, or publishes what was already sealed (SP-50). */
  async write(run: AttemptRun): Promise<AttemptEnd> {
    const { attemptId, executionRef, signal } = run;
    const begun = await this.attempts.begin(
      { attemptId, executionRef },
      (mode) => {
        this.modelStep.requireWriter(mode);
      },
    );
    if (begun.kind === 'other') {
      return await this.finishEarlierRun(run, begun.state);
    }
    const { attempt } = begun;
    const trace = new AttemptTraceState(attempt);
    const traced = await trace.traceRun(() =>
      this.takeAttempt(attempt, signal),
    );
    return traced.end;
  }

  /** Prepares the turn, has it conducted and finishes what it came to. */
  private async takeAttempt(
    attempt: RunningAttempt,
    signal: AbortSignal,
  ): Promise<TracedEnd> {
    const prepared = await this.prepare(attempt, signal);
    if (prepared.kind === 'end') {
      return prepared.ended;
    }
    const steps = this.stepsOf(prepared);
    const finished = await this.turn.conduct(prepared.turn, steps);
    new AttemptTraceState(attempt).writeRefused(finished.refused);
    const ended = await this.finish(attempt, finished);
    return { ...ended, turnCode: finished.turnCode };
  }

  private async prepare(
    attempt: RunningAttempt,
    signal: AbortSignal,
  ): Promise<Preparation> {
    if (!(await this.briefing.matchesAdmitted(attempt))) {
      return await this.endUnprepared(attempt, 'model_failure');
    }
    const cancellation = new AttemptCancellation(signal);
    // A cancelled attempt reads nothing and sends nothing; erased content cannot be read (SP-64, SP-131).
    await this.attempts.stopIfWithdrawn(attempt, cancellation);
    if (cancellation.isCancelled) {
      return await this.endUnprepared(attempt, 'cancelled');
    }
    const scope = await this.briefing.readToolScope(attempt);
    const bound = await this.toolCalls.bind({
      ...scope,
      attempt,
      signal: cancellation.signal,
    });
    const briefing = await this.briefing.compose(attempt);
    const turn = this.composeTurn(attempt, bound, briefing);
    return { kind: 'turn', attempt, turn, scope, bound, cancellation };
  }

  /** An attempt that ends before it has a turn. */
  private async endUnprepared(
    attempt: RunningAttempt,
    reason: FailureReason,
  ): Promise<Preparation> {
    const ended = await this.recordFailure(attempt, reason);
    return { kind: 'end', ended };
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

  /** The model step and the tool call of this attempt. */
  private stepsOf({
    attempt,
    scope,
    bound,
    cancellation,
  }: PreparedAttempt): TurnSteps {
    const asking = { attempt, cancellation, scope };
    return {
      generate: (request) => this.modelStep.generate(asking, request),
      invokeTool: async (call, filesRead) => ({
        ...(await bound.invoke(call, { cancellation, filesRead })),
        withdrawn: cancellation.isCancelled,
      }),
      isCancelled: () => cancellation.isCancelled,
    };
  }

  private async finish(
    attempt: RunningAttempt,
    finished: FinishedTurn,
  ): Promise<TracedEnd> {
    const { tally } = finished;
    return finished.kind === 'sealed'
      ? await this.publish(attempt, tally)
      : await this.recordFailure(attempt, finished.reason, tally);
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
