import { z } from 'zod';
import { Refusal } from '../diagnostics.js';

export const DEFAULT_STARTUP_TIMEOUT_MS = 90_000;
export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 35_000;

const timeoutMs = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(1000).max(600_000));

const schema = z.object({
  WORKER_HEALTH_HOST: z.string().min(1).default('0.0.0.0'),
  WORKER_HEALTH_PORT: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(65535))
    .prefault('3003'),
  WORKER_ROLE: z.enum(['inactive']).default('inactive'),
  WORKER_STARTUP_TIMEOUT_MS: timeoutMs.prefault(String(DEFAULT_STARTUP_TIMEOUT_MS)),
  WORKER_SHUTDOWN_TIMEOUT_MS: timeoutMs.prefault(String(DEFAULT_SHUTDOWN_TIMEOUT_MS)),
});

export type WorkerConfig = {
  readonly healthHost: string;
  readonly healthPort: number;
  readonly role: 'inactive';
  readonly startupTimeoutMs: number;
  readonly shutdownTimeoutMs: number;
};

function issueFieldNames(issues: z.ZodIssue[]): string[] {
  return [...new Set(issues.map((issue) => issue.path.join('.')).filter(Boolean))].sort();
}

function refusalCodeForFields(fields: string[]): string {
  if (fields.length === 0) return 'config-invalid';
  const slug = fields
    .map((field) => field.toLowerCase().replaceAll('_', '-'))
    .join('-and-');
  const code = `config-invalid-${slug}`;
  return /^[a-z][a-z0-9-]{0,63}$/.test(code) ? code : 'config-invalid';
}

export function readWorkerConfig(env: Readonly<Record<string, string | undefined>>): WorkerConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Refusal(refusalCodeForFields(issueFieldNames(parsed.error.issues)));
  }
  return {
    healthHost: parsed.data.WORKER_HEALTH_HOST,
    healthPort: parsed.data.WORKER_HEALTH_PORT,
    role: parsed.data.WORKER_ROLE,
    startupTimeoutMs: parsed.data.WORKER_STARTUP_TIMEOUT_MS,
    shutdownTimeoutMs: parsed.data.WORKER_SHUTDOWN_TIMEOUT_MS,
  };
}