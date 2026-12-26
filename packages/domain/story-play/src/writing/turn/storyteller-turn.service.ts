import type {
  createTurnService,
  ToolInvocation,
  ToolOutcome,
  StepObservation,
  StepRequest,
  TurnPorts,
} from '@offscreen/agents/turn';
import { ToolCallTally } from './tool-call-tally.state.js';
import { TurnProgressState } from './turn-progress.state.js';
import { decideTurnEnd } from './turn.rules.js';
import type { FinishedTurn, PreparedTurn, TurnSteps } from './turn.types.js';

/** Agents' turn over these ports. */
export type AgentTurn = (
  ports: TurnPorts,
) => Pick<ReturnType<typeof createTurnService>, 'takeTurn'>;

/** One turn under way. */
interface Turn {
  readonly steps: TurnSteps;
  readonly progress: TurnProgressState;
  readonly tally: ToolCallTally;
  readonly toolNames: ReadonlySet<string>;
}

type RefusedByAgents = Parameters<NonNullable<TurnPorts['callRefused']>>[0];

/** One prepared turn of the Storyteller: tool calls until it submits or its work runs out (SP-60). */
export class StorytellerTurnService {
  constructor(
    private readonly agentTurn: AgentTurn,
    private readonly now: () => number,
  ) {}

  /** What a step throws is thrown after the turn, and nothing is answered. */
  async conduct(
    { definition, turn }: PreparedTurn,
    steps: TurnSteps,
  ): Promise<FinishedTurn> {
    const conducted: Turn = {
      steps,
      progress: new TurnProgressState(),
      tally: new ToolCallTally(),
      toolNames: new Set(definition.tools.map((tool) => tool.name)),
    };
    const { code: turnCode, notInvoked } = await this.agentTurn(
      this.connect(conducted),
    ).takeTurn(definition, turn);
    const { progress, tally, toolNames } = conducted;
    progress.rethrowKept();
    const end = decideTurnEnd({
      turnCode,
      modelFailure: progress.failureReason,
      endedOnRefusedSubmission: tally.endedOnRefusedSubmission,
    });
    const refused = progress.refusedCalls;
    const unrun = notInvoked.map(({ key, toolName, input }) => ({
      effectKey: key,
      tool: this.keepName(toolNames, toolName),
      input,
    }));
    return { ...end, turnCode, tally: tally.counts, refused, unrun };
  }

  /** A name the model made up is never kept (SP-226, SP-250). */
  private keepName(toolNames: ReadonlySet<string>, name: string): string {
    return toolNames.has(name) ? name : 'unknown';
  }

  /** What Agents calls back while it conducts the turn. */
  private connect(turn: Turn): TurnPorts {
    return {
      generateStep: (request) => this.generateStep(turn, request),
      invokeTool: (call) => this.invokeTool(turn, call),
      callRefused: (refused) => {
        this.countRefusedCall(turn, refused);
      },
      now: this.now,
      isCancelled: () => turn.progress.isStopped || turn.steps.isCancelled(),
    };
  }

  private async generateStep(
    { steps, progress }: Turn,
    request: StepRequest,
  ): Promise<StepObservation> {
    try {
      const answer = await steps.generate(request);
      progress.note(answer);
      return answer.observation;
    } catch (error) {
      progress.keepError(error);
      return { kind: 'cancelled', code: 'step-error' };
    }
  }

  private async invokeTool(
    { steps, progress, tally }: Turn,
    call: ToolInvocation,
  ): Promise<ToolOutcome> {
    try {
      const answer = await steps.invokeTool(call, progress.filesRead);
      progress.note(answer);
      progress.holdFilesRead(answer.filesRead);
      tally.countAnswered(call.toolName, answer.outcome.kind);
      return answer.outcome;
    } catch (error) {
      progress.keepError(error);
      return { kind: 'cancelled', effect: 'none' };
    }
  }

  /** A call Agents refused before it ran. */
  private countRefusedCall(
    { progress, tally, toolNames }: Turn,
    { ordinal, toolName, code }: RefusedByAgents,
  ): void {
    tally.countNeverRun(toolName);
    const tool = this.keepName(toolNames, toolName);
    progress.addRefused({ ordinal, tool, code, atMs: this.now() });
  }
}
