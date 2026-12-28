import { databaseEnvSchema } from './database-config.schema.js';
import type { DatabaseConfig } from './database-config.schema.js';

/** A query that has had no answer this long after the statement timeout rejects, and its connection is discarded. */
const QUERY_DEADLINE_MARGIN_MS = 1000;
/** Connections are recycled after this long, so server failover and DNS changes are picked up. */
const MAX_LIFETIME_SECONDS = 1800;
/** The URL parameters that only say how the connection is encrypted. */
const TLS_PARAMETERS = new Set(['sslmode', 'sslrootcert', 'sslcert', 'sslkey']);
/** A parameter name that is safe to repeat: anything else may be a piece of an unencoded password. */
const PLAIN_NAME = /^[a-z_]+$/i;

export function readDatabaseConfig(
  env: Record<string, string | undefined>,
  applicationName?: string,
): DatabaseConfig {
  const parsed = databaseEnvSchema.safeParse(env);
  const invalid = parsed.success
    ? []
    : parsed.error.issues.map((issue) => issue.path.join('.'));
  const foreign = invalid.includes('DATABASE_URL')
    ? []
    : findForeignParameters(env.DATABASE_URL);
  if (!parsed.success || foreign.length > 0) {
    const address =
      foreign.length > 0
        ? [`DATABASE_URL${describeParameters(foreign, env.DATABASE_URL)}`]
        : [];
    throw new Error(
      `Invalid database configuration: ${[...address, ...invalid].join(', ')}`,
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
    // The server ends a connection whose transaction, a single statement included, runs longer.
    options: `-c transaction_timeout=${parsed.data.DB_TRANSACTION_TIMEOUT_MS.toString()}`,
    idleTimeoutMillis: 30_000,
    maxLifetimeSeconds: MAX_LIFETIME_SECONDS,
    ...(applicationName === undefined
      ? {}
      : { application_name: applicationName }),
  };
}

/** The parameters that are not TLS settings; the driver lets each of them win over ours (DB-72). */
function findForeignParameters(url: string | undefined): string[] {
  const names = new Set(new URL(url ?? '').searchParams.keys());
  return [...names].filter((name) => !TLS_PARAMETERS.has(name));
}

/** The refused parameters by name, never by value (DB-78). */
function describeParameters(names: readonly string[], url = ''): string {
  // An "@" after the "?" says that the "?" may stand inside an unencoded password.
  const query = url.slice(url.indexOf('?'));
  if (query.includes('@') || !names.every((name) => PLAIN_NAME.test(name))) {
    return '';
  }
  return ` (parameter${names.length === 1 ? '' : 's'} ${names.join(', ')})`;
}
