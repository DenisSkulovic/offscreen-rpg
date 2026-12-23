import { z } from 'zod';

function positiveInteger(defaultValue: string, maximum: number) {
  return z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(maximum))
    .prefault(defaultValue);
}

export const databaseEnvSchema = z.object({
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
