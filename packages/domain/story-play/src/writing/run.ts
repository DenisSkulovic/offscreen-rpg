// The writer turn as a Workflow may run it: the Agents core and the writer policy only.
import {
  runTurn,
  type TurnDefinition,
  type TurnOutcome,
  type TurnPorts,
} from '@offscreen/agents/turn';
import { writerTurnLimits } from './policy.js';

/** Beside the writer policy: the bounds the Workflow and the step Activity enforce. */
export const WRITER_EXECUTION = Object.freeze({
  /** Instructions, messages and exposed tool descriptors of one step. */
  maxStepInputBytes: 1024 * 1024,
  /** Workflow history size at which no further step is sent. */
  maxHistoryBytes: 8 * 1024 * 1024,
  /** The output bound one step's quote reserves. */
  maxStepOutputTokens: 65_536,
  /** A second try follows only a try proven released and unsent. */
  maxStepTries: 2,
  /** One provider send; the Activity timeout and the Worker grace time exceed it. */
  stepDeadlineMs: 5 * 60_000,
});

export interface WriterTurnInput {
  readonly definition: TurnDefinition;
  readonly mission: string;
  readonly direction: string;
}

/** The caller supplies the ports. */
export function runWriterTurn(
  ports: TurnPorts,
  mission: WriterTurnInput,
  admitted: {
    taskId: string;
    runId: string;
    turnId: string;
    deadlineAt: number;
  },
): Promise<TurnOutcome> {
  return runTurn(
    mission.definition,
    {
      taskId: admitted.taskId,
      runId: admitted.runId,
      turnId: admitted.turnId,
      mission: mission.mission,
      userInput: mission.direction,
      scopeRef: `writer:${admitted.taskId}`,
      limits: writerTurnLimits(admitted.deadlineAt),
    },
    ports,
  );
}
