// Turn admission (AGT-1 to AGT-4): nothing reaches a port until the definition, the task and its
// limits are valid and the initial context fits.
import { validateExecutionDefinition } from '../composition/definition.rules.js';
import {
  assembleModelContext,
  resolveCaps,
} from '../context/model-context.rules.js';
import type {
  Admission,
  AdmittedTurn,
  TurnDefinition,
} from './admission.types.js';
import { resolveTurnLimits } from './limits.rules.js';
import type { TurnCode } from './outcome.types.js';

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
