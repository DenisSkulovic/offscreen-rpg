import type { z } from 'zod';
import type { InvalidInput } from './operation.types.js';

/** `about` names what was checked when it is not the caller's input itself (DC-83). */
export function toInvalidInput(
  error: z.ZodError,
  about: readonly string[] = [],
): InvalidInput {
  return {
    kind: 'invalid_input',
    issues: error.issues.map(({ path, message }) => {
      const at = [...about, ...path];
      return `${at.length === 0 ? '(input)' : at.join('.')}: ${message}`;
    }),
  };
}
