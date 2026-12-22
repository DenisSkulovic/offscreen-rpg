import {
  runTurn,
  type ToolInvocation,
  type ToolOutcome,
  type TurnCode,
  type TurnPorts,
} from '@offscreen/agents/turn';
import type { CallTally } from '../attempt-end.types.js';
import { traceRefused, traceTool } from '../attempt/telemetry.js';
import { AttemptCancellation } from './attempt-cancellation.state.js';
import type { AttemptPermissionService } from './attempt-permission.service.js';
import type { AskingTurn, ModelStepService } from './model-step.service.js';
import { ModelStepsState } from './model-steps.state.js';
import type { RunningAttempt } from './running-attempt.types.js';
import { ToolCallTally } from './tool-call-tally.state.js';
import { decideTurnEnd, type TurnEnd } from './turn-end.rules.js';
import type {
  PreparedTools,
  TurnPreparationService,
} from './turn-preparation.service.js';

/** How the turn ended; a turn cancelled before it began has no code and no calls. */
export type FinishedTurn = TurnEnd & {
  readonly turnCode?: TurnCode;
  readonly tally?: Readonly<CallTally>;
};

/** One turn under way. */
interface Turn extends AskingTurn {
  readonly tools: PreparedTools;
  readonly tally: ToolCallTally;
}

/** Lets the Storyteller take its turn: it calls tools until it submits a passage or its work runs out (SP-50, SP-60). */
export class StorytellerTurnService {
  constructor(
    private readonly preparation: Pick<
      TurnPreparationService,
      'prepareTools' | 'prepareBriefing'
    >,
    private readonly permission: Pick<
      AttemptPermissionService,
      'stopIfWithdrawn'
    >,
    private readonly models: Pick<ModelStepService, 'generate'>,
    private readonly clock: () => Date,
  ) {}

  /** A turn that runs again after a crash replays what was recorded: outcomes are read, never remembered. */
  async takeTurn(
    attempt: RunningAttempt,
    signal: AbortSignal,
  ): Promise<FinishedTurn> {
    const cancellation = new AttemptCancellation(signal);
    const tools = await this.preparation.prepareTools(
      attempt,
      cancellation.signal,
    );
    // A cancelled attempt reads nothing and sends nothing; erased content cannot be read (SP-64, SP-131).
    await this.permission.stopIfWithdrawn(attempt, cancellation);
    if (cancellation.isCancelled) {
      return { kind: 'failed', reason: 'cancelled' };
    }
    const briefing = await this.preparation.prepareBriefing(attempt);

    const steps = new ModelStepsState();
    const tally = new ToolCallTally();
    const { toolsFor } = tools;
    const { code: turnCode } = await runTurn(
      { ...tools.agent, instructions: briefing.instructions },
      {
        turnId: attempt.attemptId,
        userInput: briefing.userInput,
        limits: tools.limits,
      },
      this.connect({ attempt, cancellation, steps, toolsFor, tools, tally }),
    );
    steps.rethrowCrash();

    const end = decideTurnEnd({
      turnCode,
      modelFailure: steps.failureReason,
      endedOnRefusedSubmission: tally.endedOnRefusedSubmission,
    });
    return { ...end, turnCode, tally: tally.counts };
  }

  /** What Agents calls back while it conducts the turn. */
  private connect(turn: Turn): TurnPorts {
    return {
      generateStep: (request) => this.models.generate(turn, request),
      invokeTool: (call) => this.invokeTool(turn, call),
      callRefused: (refused) => {
        this.countRefusedCall(turn, refused);
      },
      now: () => this.clock().getTime(),
      isCancelled: () => turn.cancellation.isCancelled,
    };
  }

  private async invokeTool(
    { attempt, cancellation, tools, tally }: Turn,
    call: ToolInvocation,
  ): Promise<ToolOutcome> {
    await this.permission.stopIfWithdrawn(attempt, cancellation);
    const outcome = await traceTool(
      attempt,
      call,
      tools.names.has(call.toolName),
      () => tools.invoke(call),
    );
    tally.countAnswered(call.toolName, outcome.kind);
    return outcome;
  }

  /** A call Agents refused before it ran; a name the model made up is never written (SP-226). */
  private countRefusedCall(
    { attempt, tools, tally }: Turn,
    refused: Parameters<NonNullable<TurnPorts['callRefused']>>[0],
  ): void {
    const { toolName } = refused;
    tally.countNeverRun(toolName);
    const name = tools.names.has(toolName) ? toolName : 'unknown';
    traceRefused(attempt, refused, name);
  }
}
