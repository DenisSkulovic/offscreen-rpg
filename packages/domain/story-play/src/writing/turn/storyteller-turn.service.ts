import type { createTurnService, TurnPorts } from '@offscreen/agents/turn';
import type { FinishedTurn, PreparedTurn, TurnSteps } from './turn.types.js';

/** Agents' turn over these ports. */
export type AgentTurn = (
  ports: TurnPorts,
) => Pick<ReturnType<typeof createTurnService>, 'takeTurn'>;

/** One prepared turn of the Storyteller, over the steps it is given (SP-60). */
export class StorytellerTurnService {
  constructor(
    private readonly agentTurn: AgentTurn,
    private readonly now: () => number,
  ) {}

  conduct(prepared: PreparedTurn, steps: TurnSteps): Promise<FinishedTurn> {
    throw new Error(
      `not built: ${prepared.turn.turnId} ${typeof steps} ${typeof this.agentTurn} ${typeof this.now}`,
    );
  }
}
