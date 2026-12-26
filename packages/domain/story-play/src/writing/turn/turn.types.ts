import type {
  AdmittedTurn,
  StepObservation,
  StepRequest,
  ToolInvocation,
  ToolOutcome,
  TurnCode,
  TurnDefinition,
  TurnLimits,
} from '@offscreen/agents/turn';
import type { FailureReason } from '../../schemas/shapes.schema.js';
import type { CallTally } from '../../story/attempt-end.types.js';
import type { FileRead } from '../../tools/story-tool.types.js';
import type { TurnEnd } from './turn.rules.js';

/** One turn as it was prepared, once: plain data that every step is conducted from (SP-245). */
export interface PreparedTurn {
  readonly definition: TurnDefinition;
  readonly turn: AdmittedTurn & { readonly limits: TurnLimits };
}

/** What a model step answers. */
export interface ModelStepAnswer {
  readonly observation: StepObservation;
  /** Why the model call failed. */
  readonly failure?: FailureReason;
  /** The attempt may not go on (SP-64). */
  readonly withdrawn: boolean;
}

/** What a tool call answers. */
export interface ToolStepAnswer {
  readonly outcome: ToolOutcome;
  /** The files read once the call ran (SP-244). */
  readonly filesRead: readonly FileRead[];
  /** The attempt may not go on (SP-64). */
  readonly withdrawn: boolean;
}

/** The steps a turn is given. */
export interface TurnSteps {
  generate(request: StepRequest): Promise<ModelStepAnswer>;
  invokeTool(
    call: ToolInvocation,
    filesRead: readonly FileRead[],
  ): Promise<ToolStepAnswer>;
  /** Cancelled from outside, between two steps. */
  isCancelled(): boolean;
}

/** A call Agents refused without invoking it, and when (SP-226, SP-255). */
export interface RefusedCall {
  readonly ordinal: number;
  /** The name of a tool of the turn, otherwise `unknown`. */
  readonly tool: string;
  readonly code: string;
  readonly atMs: number;
}

/** A call a model answer proposed and nothing ran (SP-250). */
export interface UnrunCall {
  /** `<step id>:c<place>`: its step and its place in the answer. No call that runs has such a key. */
  readonly effectKey: string;
  /** The name of a tool of the turn, otherwise `unknown`. */
  readonly tool: string;
  /** Only its digest is kept. */
  readonly input?: unknown;
}

/** How the turn ended. */
export type FinishedTurn = TurnEnd & {
  readonly turnCode: TurnCode;
  readonly tally: Readonly<CallTally>;
  readonly refused: readonly RefusedCall[];
  readonly unrun: readonly UnrunCall[];
};
