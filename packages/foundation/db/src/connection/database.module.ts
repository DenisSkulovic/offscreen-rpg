import { DatabaseClient, type Database } from './database.client';
import type { DatabaseConfig } from './database-config.schema';

/** The pool and client of one process; its caller owns their lifetime. */
export function createDatabase(
  config: DatabaseConfig,
  onBackgroundError: (error: Error) => void,
): Database {
  return new DatabaseClient(config, onBackgroundError);
}
