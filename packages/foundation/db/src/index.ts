export { createDatabase } from './connection/database.module.js';
export { readDatabaseFailure } from './connection/database-failure.rules.js';
export type { DatabaseFailure } from './connection/database-failure.rules.js';
export type {
  Database,
  Db,
  Executor,
  Tx,
} from './connection/database.client.js';
export { readDatabaseConfig } from './connection/database-config.rules.js';
export type { DatabaseConfig } from './connection/database-config.schema.js';
