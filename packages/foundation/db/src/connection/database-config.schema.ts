import { z } from 'zod';

export interface DatabaseConfig {
  readonly connectionString: string;
  readonly max: number;
  readonly connectionTimeoutMillis: number;
  readonly statement_timeout: number;
  readonly idle_in_transaction_session_timeout: number;
  readonly query_timeout: number;
  /** Startup parameters of every connection, for a setting the driver has no name for. */
  readonly options: string;
  readonly idleTimeoutMillis: number;
  readonly maxLifetimeSeconds: number;
  readonly application_name?: string;
}

const digits = z.string().regex(/^\d+$/).transform(Number);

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
  DB_POOL_MAX: digits.pipe(z.number().int().min(1).max(100)).prefault('5'),
  DB_CONNECT_TIMEOUT_MS: digits
    .pipe(z.number().int().min(1).max(60_000))
    .prefault('2000'),
  DB_STATEMENT_TIMEOUT_MS: digits
    .pipe(z.number().int().min(1).max(300_000))
    .prefault('10000'),
  DB_IDLE_TRANSACTION_TIMEOUT_MS: digits
    .pipe(z.number().int().min(1).max(300_000))
    .prefault('10000'),
  DB_TRANSACTION_TIMEOUT_MS: digits
    .pipe(z.number().int().min(1).max(300_000))
    .prefault('60000'),
});
