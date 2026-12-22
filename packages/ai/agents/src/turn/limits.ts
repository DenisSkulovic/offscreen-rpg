// Admitted work limits (AGT-2, AGT-3, AGT-73). Every value comes from trusted admission.
import type { AgentLimits, Terminal } from '../composition/definition.js';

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

const NON_NEGATIVE = [
  'deadlineAt',
  'maxToolAttempts',
  'finalTimeReserveMs',
] as const;
const POSITIVE = [
  'maxSteps',
  'maxCallsPerStep',
  'maxToolInputBytes',
  'maxToolResultBytes',
  'maxCumulativeToolResultBytes',
  'maxCumulativeInputTokens',
  'maxCumulativeOutputTokens',
  'finalOutputTokens',
] as const;

const integer = (
  value: unknown,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= min &&
  value <= max;

/** The limits only a tool terminal has. */
function wellFormedSubmission(raw: (key: string) => unknown): boolean {
  const reminders = raw('textReminders');
  return (
    integer(raw('submissionAttempts'), 1, 3) &&
    (reminders === undefined || integer(reminders, 0))
  );
}

/** Whether `value` holds exactly the expected keys, each in range. */
function wellFormed(
  value: unknown,
  toolTerminal: boolean,
): value is TurnLimits {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const raw = (key: string): unknown => Reflect.get(value, key);
  const keys: readonly string[] = [
    ...NON_NEGATIVE,
    ...POSITIVE,
    ...(toolTerminal ? ['submissionAttempts', 'textReminders'] : []),
  ];
  return (
    Object.keys(value).every((key) => keys.includes(key)) &&
    NON_NEGATIVE.every((key) => integer(raw(key), 0)) &&
    POSITIVE.every((key) => integer(raw(key), 1)) &&
    (!toolTerminal || wellFormedSubmission(raw))
  );
}

/** Whether the lowered limits still leave room for a final step and its reserve. */
function usable(limits: TurnLimits): boolean {
  const reserved = limits.submissionAttempts;
  const roomForSubmission =
    reserved === undefined ||
    (limits.maxSteps > reserved && limits.maxToolAttempts > reserved);
  return (
    limits.maxSteps >= 1 &&
    limits.maxCumulativeOutputTokens > limits.finalOutputTokens &&
    roomForSubmission
  );
}

/**
 * The admitted limits lowered to the definition's ceilings, or undefined when they are refused.
 * Nothing is clamped: a missing, extra or out-of-range value refuses the whole set.
 */
export function resolveTurnLimits(
  value: unknown,
  ceiling: AgentLimits,
  terminal: Terminal,
): TurnLimits | undefined {
  if (!wellFormed(value, typeof terminal === 'object')) {
    return undefined;
  }
  const limits: TurnLimits = Object.freeze({
    ...value,
    maxSteps: Math.min(value.maxSteps, ceiling.maxSteps),
    maxToolAttempts: Math.min(value.maxToolAttempts, ceiling.maxToolCalls),
  });
  return usable(limits) ? limits : undefined;
}
