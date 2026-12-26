// The turn's ports (AGT-1, AGT-6). Workflow-safe: types only from `ai`. Everything crossing them is
// plain JSON (AGT-70). Ports return business outcomes; a throw is mapped by the turn (AGT-7, AGT-18).
import type { JSONValue, ModelMessage } from 'ai';
import type { Terminal } from '../definition/definition.types.js';

export type StepRequest = Readonly<{
  /** `<turnId>:s<n>`, from 1 (AGT-128). */
  stepId: string;
  instructions: string;
  messages: readonly ModelMessage[];
  /** Names of the tools offered in this step. */
  exposure: readonly string[];
  finalOnly: boolean;
  terminal: Terminal;
  remaining: Readonly<{
    deadlineAt: number;
    inputTokens: number;
    /** The most output this step may produce. */
    outputTokens: number;
  }>;
}>;

/** Token counts the provider reported for one step; a missing count is counted as offered (AGT-37). */
export type StepUsage = Readonly<{
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
}>;

export type ProposedCall = Readonly<{
  toolCallId: string;
  toolName: string;
  input: JSONValue;
}>;

export type StepObservation =
  | {
      kind: 'answer';
      text?: string;
      object?: JSONValue;
      responseMessages: readonly ModelMessage[];
      usage?: StepUsage;
    }
  | {
      kind: 'proposals';
      calls: readonly ProposedCall[];
      responseMessages: readonly ModelMessage[];
      usage?: StepUsage;
    }
  | { kind: 'refused' | 'failed' | 'unknown' | 'cancelled'; code: string };

export type ToolOutcome =
  /** Known success; the output is what the model sees. */
  | { kind: 'ok'; output: JSONValue }
  /** Known no effect; the model may correct the call. */
  | { kind: 'recoverable'; code: string; detail?: string }
  | { kind: 'denied' | 'failed'; code: string; effect: 'none' | 'applied' }
  | { kind: 'cancelled'; effect: 'none' | 'applied' }
  /** Possibly applied; the consumer resolves it by `recoveryRef`. */
  | { kind: 'unknown'; recoveryRef: string };

export type ToolInvocation = Readonly<{
  ordinal: number;
  /** `<turnId>:e<ordinal>` (AGT-44). */
  effectKey: string;
  toolName: string;
  toolCallId: string;
  input: JSONValue;
}>;

export interface TurnPorts {
  generateStep(request: StepRequest): Promise<StepObservation>;
  invokeTool(call: ToolInvocation): Promise<ToolOutcome>;
  /** Told of each call refused without being invoked (AGT-80, AGT-101); it changes nothing. */
  callRefused?(refused: {
    readonly ordinal: number;
    readonly toolName: string;
    readonly code: string;
  }): void;
  /** The host clock (Workflow time inside a Workflow). */
  now(): number;
  isCancelled(): boolean;
}
