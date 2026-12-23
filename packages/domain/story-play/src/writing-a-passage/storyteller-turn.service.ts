import {
  createTurnService,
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
  PreparedTurn,
  TurnPreparationService,
} from './turn-preparation.service.js';

/** How the turn ended; a turn cancelled before it began has no code and no calls. */
export type FinishedTurn = TurnEnd & {
  readonly turnCode?: TurnCode;
  readonly tally?: Readonly<CallTally>;
};

/** One turn under way. */
interface Turn extends AskingTurn {
  readonly prepared: PreparedTurn;
  readonly tally: ToolCallTally;
}

/** Lets the Storyteller take its turn: it calls tools until it submits a passage or its work runs out (SP-50, SP-60). */
export class StorytellerTurnService {
  constructor(
    private readonly preparation: Pick<TurnPreparationService, 'prepare'>,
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
    // A cancelled attempt reads nothing and sends nothing; erased content cannot be read (SP-64, SP-131).
    await this.permission.stopIfWithdrawn(attempt, cancellation);
    if (cancellation.isCancelled) {
      return { kind: 'failed', reason: 'cancelled' };
    }
    const prepared = await this.preparation.prepare(
      attempt,
      cancellation.signal,
    );

    const steps = new ModelStepsState();
    const tally = new ToolCallTally();
    const { toolsFor } = prepared;
    const turn = createTurnService(
      this.connect({ attempt, cancellation, steps, toolsFor, prepared, tally }),
    );
    const { code: turnCode } = await turn.takeTurn(prepared.agent, {
      turnId: attempt.attemptId,
      userInput: prepared.userInput,
      limits: prepared.limits,
    });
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
    { attempt, cancellation, prepared, tally }: Turn,
    call: ToolInvocation,
  ): Promise<ToolOutcome> {
    await this.permission.stopIfWithdrawn(attempt, cancellation);
    const outcome = await traceTool(
      attempt,
      call,
      prepared.names.has(call.toolName),
      () => prepared.invoke(call),
    );
    tally.countAnswered(call.toolName, outcome.kind);
    return outcome;
  }

  /** A call Agents refused before it ran; a name the model made up is never written (SP-226). */
  private countRefusedCall(
    { attempt, prepared, tally }: Turn,
    refused: Parameters<NonNullable<TurnPorts['callRefused']>>[0],
  ): void {
    const { toolName } = refused;
    tally.countNeverRun(toolName);
    const name = prepared.names.has(toolName) ? toolName : 'unknown';
    traceRefused(attempt, refused, name);
  }
}
