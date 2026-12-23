import type { z } from 'zod';
import type { InvalidInput } from './collection.types.js';

export function toInvalidInput(error: z.ZodError): InvalidInput {
  return {
    kind: 'invalid-input',
    issues: error.issues.map(
      (issue) => `${issue.path.join('.') || '(input)'}: ${issue.message}`,
    ),
  };
}
