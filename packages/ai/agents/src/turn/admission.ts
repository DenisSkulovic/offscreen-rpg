// Turn admission (AGT-1 to AGT-4): nothing reaches a port until the definition, the task and its
// limits are valid and the initial context fits.
import type { ModelMessage } from 'ai';
import {
  validateExecutionDefinition,
  type ExecutionDefinition,
} from '../composition/definition.js';
import {
  assembleModelContext,
  resolveCaps,
  type ContextCaps,
} from '../context/model-context.js';
import { resolveTurnLimits, type TurnLimits } from './limits.js';
import type { TurnCode } from './outcome.js';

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
  mission: string;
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

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';
const nonEmpty = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

const DEFINITION_KEYS = ['tools', 'terminal', 'limits', 'instructions', 'caps'];

function wellShaped(definition: unknown, admitted: unknown): boolean {
  return (
    isObject(definition) &&
    Object.keys(definition).every((key) => DEFINITION_KEYS.includes(key)) &&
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
  const checked = validateExecutionDefinition({
    tools: definition.tools,
    terminal: definition.terminal,
    limits: definition.limits,
  });
  const caps = resolveCaps(definition.caps);
  const limits = checked.ok
    ? resolveTurnLimits(
        admitted.limits,
        checked.definition.limits,
        checked.definition.terminal,
      )
    : undefined;
  if (!checked.ok || caps === undefined || limits === undefined) {
    return 'invalid-admission';
  }
  const context = assembleModelContext({
    instructions: definition.instructions,
    mission: admitted.mission,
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
    definition: checked.definition,
    limits,
    caps,
    ...context.value,
  };
}
