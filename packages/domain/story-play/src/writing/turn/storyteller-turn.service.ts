import { composeAgent } from '@offscreen/agents/composition';
import type {
  ToolInvocation,
  ToolOutcome,
  TurnCode,
  TurnPorts,
  createTurnService,
} from '@offscreen/agents/turn';
import type { AttemptCancellation } from '../../attempts/attempt-cancellation.state.js';
import type { AttemptService } from '../../attempts/attempt.service.js';
import type { CallTally } from '../../story/attempt-end.types.js';
import type { RunningAttempt } from '../../story/running-attempt.types.js';
import type { Mode } from '../../story/story-play.types.js';
import type { BriefedToolContext } from '../../tools/story-tool.types.js';
import type { Briefing } from '../briefing/briefing.types.js';
import type { ModelStepService } from './model-step/model-step.service.js';
import { ModelStepsState } from './model-step/model-steps.state.js';
import { ToolCallTally } from './tool-call-tally.state.js';
import type {
  BoundTools,
  ToolCallService,
} from './tool-calls/tool-call.service.js';
import { TurnTraceState } from './turn-trace.state.js';
import {
  calculateTurnLimits,
  decideTurnEnd,
  type TurnEnd,
} from './turn.rules.js';

const TOOL_VERSION = '1.0.0';

/** Agents' turn over these ports; the clock is the composer's. */
export type AgentTurn = (
  ports: Omit<TurnPorts, 'now'>,
) => Pick<ReturnType<typeof createTurnService>, 'takeTurn'>;

/** How the turn ended. */
export type FinishedTurn = TurnEnd & {
  readonly turnCode: TurnCode;
  readonly tally: Readonly<CallTally>;
};

/** One turn under way. */
interface Turn {
  readonly attempt: RunningAttempt;
  readonly cancellation: AttemptCancellation;
  readonly steps: ModelStepsState;
  readonly tally: ToolCallTally;
  readonly trace: TurnTraceState;
  readonly bound: BoundTools;
  readonly toolsFor: Parameters<ModelStepService['generate']>[0]['toolsFor'];
}

/** One briefed turn of the Storyteller: tool calls until it submits or its work runs out (SP-60). */
export class StorytellerTurnService {
  constructor(
    private readonly attempts: Pick<AttemptService, 'stopIfWithdrawn'>,
    private readonly toolCalls: Pick<
      ToolCallService,
      'bind' | 'recordNotInvoked'
    >,
    private readonly modelStep: Pick<
      ModelStepService,
      'requireWriter' | 'generate'
    >,
    private readonly agentTurn: AgentTurn,
  ) {}

  /** Refuses a mode this Worker has no route for (SP-202). */
  requireWriter(mode: Mode): void {
    this.modelStep.requireWriter(mode);
  }

  async bindTools(
    attempt: RunningAttempt,
    scope: BriefedToolContext,
    cancellation: AttemptCancellation,
  ): Promise<BoundTools> {
    return await this.toolCalls.bind({
      ...scope,
      attempt,
      signal: cancellation.signal,
    });
  }

  /** A turn that runs again after a crash replays what was recorded: outcomes are read, never remembered. */
  async takeTurn(
    attempt: RunningAttempt,
    bound: BoundTools,
    briefing: Briefing,
    cancellation: AttemptCancellation,
  ): Promise<FinishedTurn> {
    const { limits } = briefing;
    const composed = this.composeTools(bound, limits);
    const steps = new ModelStepsState();
    const tally = new ToolCallTally();
    const turn: Turn = {
      attempt,
      cancellation,
      steps,
      tally,
      trace: new TurnTraceState(attempt),
      bound,
      toolsFor: composed.bindings.toolsFor.bind(composed.bindings),
    };
    const { code: turnCode } = await this.agentTurn(
      this.connect(turn),
    ).takeTurn(
      { ...composed.definition, instructions: briefing.instructions },
      {
        turnId: attempt.attemptId,
        userInput: briefing.userInput,
        limits: calculateTurnLimits(
          limits,
          attempt.startedAt.getTime() + limits.deadlineMs,
        ),
      },
    );
    steps.rethrowCrash();

    const end = decideTurnEnd({
      turnCode,
      modelFailure: steps.failureReason,
      endedOnRefusedSubmission: tally.endedOnRefusedSubmission,
    });
    return { ...end, turnCode, tally: tally.counts };
  }

  /** The tools and `submit`, with as much work as the policy allows (SP-54, SP-197). */
  private composeTools(bound: BoundTools, limits: Briefing['limits']) {
    const composed = composeAgent({
      tools: bound.bindings.map((binding) => ({
        binding,
        version: TOOL_VERSION,
      })),
      terminal: { tool: 'submit' },
      limits: { maxSteps: limits.steps, maxToolCalls: limits.toolCalls },
    });
    if (!composed.ok) {
      throw new Error(`the Storyteller does not compose: ${composed.code}`);
    }
    return composed;
  }

  /** What Agents calls back while it conducts the turn. */
  private connect(turn: Turn): Omit<TurnPorts, 'now'> {
    const { attempt, cancellation, steps, toolsFor } = turn;
    const asking = {
      attempt,
      cancellation,
      steps,
      toolsFor,
      recordNotInvoked: (
        calls: Parameters<ToolCallService['recordNotInvoked']>[1],
      ) => this.toolCalls.recordNotInvoked(attempt, calls),
    };
    return {
      generateStep: (request) => this.modelStep.generate(asking, request),
      invokeTool: (call) => this.invokeTool(turn, call),
      callRefused: (refused) => {
        this.countRefusedCall(turn, refused);
      },
      isCancelled: () => cancellation.isCancelled,
    };
  }

  private async invokeTool(
    { attempt, cancellation, bound, tally, trace }: Turn,
    call: ToolInvocation,
  ): Promise<ToolOutcome> {
    await this.attempts.stopIfWithdrawn(attempt, cancellation);
    const outcome = await trace.traceTool(
      call,
      bound.names.has(call.toolName),
      () => bound.invoke(call),
    );
    tally.countAnswered(call.toolName, outcome.kind);
    return outcome;
  }

  /** A call Agents refused before it ran; a name the model made up is never written (SP-226). */
  private countRefusedCall(
    { bound, tally, trace }: Turn,
    refused: Parameters<NonNullable<TurnPorts['callRefused']>>[0],
  ): void {
    const { toolName } = refused;
    tally.countNeverRun(toolName);
    trace.traceRefused(
      refused,
      bound.names.has(toolName) ? toolName : 'unknown',
    );
  }
}
