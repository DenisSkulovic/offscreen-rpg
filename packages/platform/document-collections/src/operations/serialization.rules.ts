import { errorField } from './statement-timeout.rules.js';

/** PostgreSQL `serialization_failure`. Drizzle wraps the driver error as `cause`. */
export function isSerializationFailure(error: unknown): boolean {
  const source = errorField(error, 'cause') ?? error;
  return errorField(source, 'code') === '40001';
}
