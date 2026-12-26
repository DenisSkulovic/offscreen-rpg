// The closed turn outcome (AGT-45, AGT-46). Consumers persist the code: never rename a code or
// give it another meaning; a new meaning gets a new code.
import type { JSONValue } from 'ai';

export type TurnCode =
  /** The terminal was accepted. */
  | 'ok'
  /** The definition, the admitted task or its limits were refused; no port was called. */
  | 'invalid-admission'
  /** A proposal batch was malformed, called a tool not offered, or came in a tool-free final step. */
  | 'invalid-proposal'
  /** The answer did not have the form the terminal requires. */
  | 'invalid-answer'
  /** A call id repeated one already proposed. */
  | 'duplicate-conflict'
  /** The tool's owner refused authority. */
  | 'effect-denied'
  /** A tool failed, or its output was not JSON or over a result limit. */
  | 'effect-failed'
  /** A tool call may have applied an effect; it is listed as unresolved. */
  | 'unknown-effect'
  /** The step limit was reached without an accepted terminal. */
  | 'step-limit'
  /** The context would have passed a context cap. */
  | 'context-limit'
  /** The deadline passed. */
  | 'deadline'
  /** The host refused a step for capacity. */
  | 'capacity-limit'
  /** The token allowance was spent, or the host refused a step for its generation limit. */
  | 'generation-limit'
  /** Cancellation was observed. */
  | 'cancelled'
  /** A step failed, or was refused for a reason that is not a limit. */
  | 'generation-failed'
  /** Whether a step was sent is unknown to the host. */
  | 'generation-unresolved'
  /** A step's response could not be carried into the context (malformed, or with other provider state). */
  | 'context-incompatible';

export type TurnOutcome = Readonly<{
  code: TurnCode;
  /** Text terminal, with `ok` only. */
  answer?: string;
  /** Object terminal, with `ok` only. */
  object?: JSONValue;
  /** Tool terminal: the submission's output, with `ok` only. */
  submitted?: JSONValue;
  /** Every proposed call that never reached the tool port, in the order proposed (AGT-19). */
  notInvoked: readonly Readonly<{
    /** `<turnId>:s<n>:c<i>`, its step and its place in the batch. */
    key: string;
    toolName: string;
    input: unknown;
  }>[];
  effects: Readonly<{
    /** Effect keys of calls known to have applied an effect. */
    applied: readonly string[];
    /** Recovery references of `unknown` outcomes. */
    unresolved: readonly string[];
  }>;
  usage: Readonly<{
    steps: number;
    toolAttempts: number;
    inputTokens: number;
    outputTokens: number;
  }>;
}>;
