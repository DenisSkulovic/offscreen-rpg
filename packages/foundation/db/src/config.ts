import { z } from 'zod';

function positiveInteger(defaultValue: string, maximum: number) {
  return z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(maximum))
    .prefault(defaultValue);
}

/** A query that has had no answer this long after the statement timeout rejects, and its connection is discarded. */
const QUERY_DEADLINE_MARGIN_MS = 1000;
/** Connections are recycled after this long, so server failover and DNS changes are picked up. */
const MAX_LIFETIME_SECONDS = 1800;

const schema = z.object({
  DATABASE_URL: z.string().refine((value) => {
    try {
      const url = new URL(value);
      return (
        ['postgres:', 'postgresql:'].includes(url.protocol) &&
        url.hostname.length > 0 &&
        url.pathname.length > 1
      );
    } catch {
      return false;
    }
  }),
  DB_POOL_MAX: positiveInteger('5', 100),
  DB_CONNECT_TIMEOUT_MS: positiveInteger('2000', 60000),
  DB_STATEMENT_TIMEOUT_MS: positiveInteger('10000', 300000),
  DB_IDLE_TRANSACTION_TIMEOUT_MS: positiveInteger('10000', 300000),
});

export interface DatabaseConfig {
  connectionString: string;
  max: number;
  connectionTimeoutMillis: number;
  statement_timeout: number;
  idle_in_transaction_session_timeout: number;
  query_timeout: number;
  idleTimeoutMillis: number;
  maxLifetimeSeconds: number;
  application_name?: string;
}

export function readDatabaseConfig(
  env: Record<string, string | undefined>,
  applicationName?: string,
): DatabaseConfig {
  const parsed = schema.safeParse(env);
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
    idleTimeoutMillis: 30000,
    maxLifetimeSeconds: MAX_LIFETIME_SECONDS,
    ...(applicationName === undefined
      ? {}
      : { application_name: applicationName }),
  };
}
