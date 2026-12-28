import type { ModelMessage } from 'ai';
import type { ExecutionDefinition } from '../definition/definition.types.js';
import type { ContextCaps } from '../context/context.types.js';

/** The trusted, versioned definition; never model-controlled. */
export type TurnDefinition = ExecutionDefinition &
  Readonly<{
    instructions: string;
    /** Lower-only overrides of the context caps. */
    caps?: Partial<ContextCaps>;
  }>;

/** One admitted task. `limits` is validated before any port is called. */
export type AdmittedTurn = Readonly<{
  turnId: string;
  userInput: string;
  limits: unknown;
}>;

export type Admission = Readonly<{
  turnId: string;
  definition: ExecutionDefinition;
  limits: TurnLimits;
  caps: ContextCaps;
  instructions: string;
  messages: readonly ModelMessage[];
}>;

// Admitted work limits (AGT-2, AGT-85, AGT-199). Every value comes from trusted admission.
export type TurnLimits = Readonly<{
  /** Absolute deadline, host clock milliseconds. */
  deadlineAt: number;
  /** Including the final step. */
  maxSteps: number;
  /** Reserved per admitted batch; never refunded. */
  maxToolAttempts: number;
  maxCallsPerStep: number;
  /** Serialized input of one call. */
  maxToolInputBytes: number;
  /** Serialized `ok` output of one call. */
  maxToolResultBytes: number;
  maxCumulativeToolResultBytes: number;
  maxCumulativeInputTokens: number;
  maxCumulativeOutputTokens: number;
  /** Output kept for the final step. */
  finalOutputTokens: number;
  /** Within this much time of the deadline, the step is final. */
  finalTimeReserveMs: number;
  /** Tool terminal only, 1 to 3: final steps reserved for the submission. */
  submissionAttempts?: number;
  /** Tool terminal only: text answers that are reminded instead of ending the ordinary work. */
  textReminders?: number;
}>;
