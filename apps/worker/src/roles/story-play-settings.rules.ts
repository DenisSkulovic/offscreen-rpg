// What the Story Play role makes of its settings, or refuses.
import { readDatabaseConfig } from '@offscreen/db';
import type { Mode } from '@offscreen/story-play';
import { ConfigurationError } from '../config/env.errors.js';

/** Configuration validation guarantees these; a missing one is a startup error. */
export function requireSetting<T>(value: T | undefined, name: string): T {
  if (value === undefined) {
    throw new ConfigurationError(`Invalid Worker configuration: ${name}`);
  }
  return value;
}

/** A route that Models does not accept stops the role before any work, with the setting named (WRK-2). */
export function acceptRoute<T>(mode: Mode, make: () => T): T {
  try {
    return make();
  } catch (error) {
    throw new ConfigurationError(
      `Invalid Worker configuration: WRITER_ROUTES (the ${mode} route: ${error instanceof Error ? error.message : 'refused'})`,
    );
  }
}

/** The database package's refusal names variables only, so it is safe to print. */
export function readDatabaseSettings(
  env: Record<string, string | undefined>,
  applicationName = 'worker-story-play',
) {
  try {
    return readDatabaseConfig(env, applicationName);
  } catch (error) {
    throw new ConfigurationError(
      error instanceof Error ? error.message : String(error),
    );
  }
}
