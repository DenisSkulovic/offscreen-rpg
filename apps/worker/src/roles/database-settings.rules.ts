// The database settings of a role, whose pool is named for the role.
import { readDatabaseConfig } from '@offscreen/db';
import { ConfigurationError } from '../config/env.errors.js';

/** The database package's refusal names variables only, so it is safe to print. */
export function readDatabaseSettings(
  env: Record<string, string | undefined>,
  applicationName: string,
) {
  try {
    return readDatabaseConfig(env, applicationName);
  } catch (error) {
    throw new ConfigurationError(
      error instanceof Error ? error.message : String(error),
    );
  }
}
