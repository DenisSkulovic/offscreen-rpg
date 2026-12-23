import { z } from 'zod';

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
    .pipe(z.number().int().min(1).max(60000))
    .prefault('2000'),
  DB_STATEMENT_TIMEOUT_MS: digits
    .pipe(z.number().int().min(1).max(300000))
    .prefault('10000'),
  DB_IDLE_TRANSACTION_TIMEOUT_MS: digits
    .pipe(z.number().int().min(1).max(300000))
    .prefault('10000'),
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
