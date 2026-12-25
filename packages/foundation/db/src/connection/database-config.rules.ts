import { databaseEnvSchema } from './database-config.schema.js';
import type { DatabaseConfig } from './database-config.schema.js';

/** A query that has had no answer this long after the statement timeout rejects, and its connection is discarded. */
const QUERY_DEADLINE_MARGIN_MS = 1000;
/** Connections are recycled after this long, so server failover and DNS changes are picked up. */
const MAX_LIFETIME_SECONDS = 1800;

export function readDatabaseConfig(
  env: Record<string, string | undefined>,
  applicationName?: string,
): DatabaseConfig {
  const parsed = databaseEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      `Invalid database configuration: ${parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    );
  }
  return {
    connectionString: parsed.data.DATABASE_URL,
    max: parsed.data.DB_POOL_MAX,
    connectionTimeoutMillis: parsed.data.DB_CONNECT_TIMEOUT_MS,
    statement_timeout: parsed.data.DB_STATEMENT_TIMEOUT_MS,
    idle_in_transaction_session_timeout:
      parsed.data.DB_IDLE_TRANSACTION_TIMEOUT_MS,
    query_timeout:
      parsed.data.DB_STATEMENT_TIMEOUT_MS + QUERY_DEADLINE_MARGIN_MS,
    idleTimeoutMillis: 30_000,
    maxLifetimeSeconds: MAX_LIFETIME_SECONDS,
    ...(applicationName === undefined
      ? {}
      : { application_name: applicationName }),
  };
}
