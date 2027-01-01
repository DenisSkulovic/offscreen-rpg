// The closed codes of a turn's end (AGT-45). Consumers persist them: never rename a code or give it
// another meaning; a new meaning gets a new code.
export const TURN_CODES = [
  /** The terminal was accepted. */
  'ok',
  /** The definition, the admitted task or its limits were refused; no port was called. */
  'invalid-admission',
  /** A proposal batch was malformed, or came in a step that offered no tool. */
  'invalid-proposal',
  /** The answer did not have the form the terminal requires. */
  'invalid-answer',
  /** The tool's owner refused authority. */
  'effect-denied',
  /** A tool failed, or its output was not JSON. */
  'effect-failed',
  /** A tool call may have applied an effect; it is listed as unresolved. */
  'unknown-effect',
  /** The step limit was reached without an accepted terminal. */
  'step-limit',
  /** The context would have passed a context cap. */
  'context-limit',
  /** The deadline passed. */
  'deadline',
  /** The host refused a step for capacity. */
  'capacity-limit',
  /** The token allowance was spent, or the host refused a step for its generation limit. */
  'generation-limit',
  /** Cancellation was observed. */
  'cancelled',
  /** A step failed, or was refused for a reason that is not a limit. */
  'generation-failed',
  /** Whether a step was sent is unknown to the host. */
  'generation-unresolved',
  /** A step's response could not be carried into the context (malformed, or with other provider state). */
  'context-incompatible',
] as const;
