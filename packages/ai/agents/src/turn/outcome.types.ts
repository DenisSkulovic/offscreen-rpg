// The closed turn outcome (AGT-45, AGT-46).
import type { JSONValue } from 'ai';
import type { TURN_CODES } from './outcome.rules.js';

export type TurnCode = (typeof TURN_CODES)[number];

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
