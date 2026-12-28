// Turn admission (AGT-1 to AGT-4): nothing reaches a port until the task and its limits are valid
// and the initial context fits. The definition's tools and terminal were checked where it was
// composed (AGT-121).
import {
  assembleModelContext,
  resolveCaps,
} from '../context/model-context.rules.js';
import type { Terminal } from '../definition/definition.types.js';
import type {
  Admission,
  AdmittedTurn,
  TurnDefinition,
  TurnLimits,
} from './admission.types.js';
import type { TurnCode } from './outcome.types.js';

// Accepting admitted limits (AGT-2, AGT-85, AGT-199).
/** The most steps, and the most tool attempts, a task may have (AGT-199). */
const MOST_STEPS_OR_ATTEMPTS = 10_000;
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
function wellFormedLimits(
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

/** Whether the limits are within what a task may have and leave room for a final step and its reserve. */
function usable(limits: TurnLimits): boolean {
  const reserved = limits.submissionAttempts;
  const roomForSubmission =
    reserved === undefined ||
    (limits.maxSteps > reserved && limits.maxToolAttempts > reserved);
  return (
    Math.max(limits.maxSteps, limits.maxToolAttempts) <=
      MOST_STEPS_OR_ATTEMPTS &&
    limits.maxCumulativeOutputTokens > limits.finalOutputTokens &&
    roomForSubmission
  );
}

/**
 * The task's limits, or undefined when they are refused. Nothing is clamped: a missing, extra or
 * out-of-range value refuses the whole set.
 */
function resolveTurnLimits(
  value: unknown,
  terminal: Terminal,
): TurnLimits | undefined {
  return wellFormedLimits(value, typeof terminal === 'object') && usable(value)
    ? Object.freeze({ ...value })
    : undefined;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';
const nonEmpty = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

// A definition's other keys are ignored (AGT-84): a recorded one carries `limits`.
function wellShaped(definition: unknown, admitted: unknown): boolean {
  return (
    isObject(definition) &&
    isObject(admitted) &&
    nonEmpty(admitted.turnId) &&
    typeof admitted.userInput === 'string' &&
    typeof definition.instructions === 'string'
  );
}

export function admit(
  definition: TurnDefinition,
  admitted: AdmittedTurn,
): Admission | TurnCode {
  if (!wellShaped(definition, admitted)) {
    return 'invalid-admission';
  }
  const { tools, terminal } = definition;
  const caps = resolveCaps(definition.caps);
  const limits = resolveTurnLimits(admitted.limits, terminal);
  if (caps === undefined || limits === undefined) {
    return 'invalid-admission';
  }
  const context = assembleModelContext({
    instructions: definition.instructions,
    userInput: admitted.userInput,
    caps,
  });
  if (!context.ok) {
    return context.code === 'text-too-large'
      ? 'context-limit'
      : 'invalid-admission';
  }
  return {
    turnId: admitted.turnId,
    definition: { tools, terminal },
    limits,
    caps,
    ...context.value,
  };
}
