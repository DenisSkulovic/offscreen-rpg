// Workflow-safe seam vocabulary: types only from 'ai'.
import type { ModelMessage, JSONValue } from 'ai';
import type { Terminal } from '../composition/definition.js';

export type StepRequest = Readonly<{
  operationRef: string;
  stepId: string;
  logicalAttemptId: string;
  instructions: string;
  messages: readonly ModelMessage[];
  exposure: readonly string[]; // tool names for this step (from the definition)
  finalOnly: boolean;
  terminal: Terminal;
  remaining: Readonly<{
    deadlineAt: number;
    inputTokens: number;
    outputTokens: number;
  }>;
}>;

export type StepObservation =
  | {
      kind: 'answer';
      text?: string;
      object?: JSONValue;
      responseMessages: readonly ModelMessage[];
    }
  | {
      kind: 'proposals';
      calls: readonly {
        toolCallId: string;
        toolName: string;
        input: JSONValue;
      }[];
      responseMessages: readonly ModelMessage[];
    }
  | { kind: 'refused' | 'failed' | 'unknown' | 'cancelled'; code: string };

export type ToolOutcome =
  | { kind: 'ok'; output: JSONValue } // known success, bounded projection
  | { kind: 'recoverable'; code: string; detail?: string } // known no effect; model may correct
  | { kind: 'denied' | 'failed'; code: string; effect: 'none' | 'applied' }
  | { kind: 'cancelled'; effect: 'none' | 'applied' } // known after cancellation (WIV-M08)
  | { kind: 'unknown'; recoveryRef: string }; // possibly applied; hold

export interface TurnPorts {
  generateStep(request: StepRequest): Promise<StepObservation>; // Models/LLM
  invokeTool(
    call: Readonly<{
      ordinal: number;
      effectKey: string;
      toolName: string;
      toolCallId: string;
      input: JSONValue;
    }>,
  ): Promise<ToolOutcome>; // TOOL + domain
  now(): number; // host clock
  isCancelled(): boolean; // in-process: signal.aborted; Workflow: CancellationScope.current().consideredCancelled
}
// Ports return business outcomes; they never throw for them. An unexpected throw is mapped by the
// core to `failed` (generation) or `unknown` (tool), never to success or a known no-effect.
