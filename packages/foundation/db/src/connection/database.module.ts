import { DatabaseClient } from './database.client.js';
import type { Database } from './database.client.js';
import type { DatabaseConfig } from './database-config.schema.js';

/** The pool and client of one process; its caller owns their lifetime. */
export function createDatabase(
  config: DatabaseConfig,
  onBackgroundError: (error: Error) => void,
): Database {
  return new DatabaseClient(config, onBackgroundError);
}
