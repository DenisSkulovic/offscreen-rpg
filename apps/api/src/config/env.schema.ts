import { z } from 'zod';

const RETIRED_ENV_VARS = [
  'OFFSCREEN_DOCUMENT_STORE',
  'OFFSCREEN_DOCUMENT_ROOT',
  'OFFSCREEN_DEFAULT_RULE_ROOT_HASH',
  'OFFSCREEN_DEFAULT_RULE_SOURCE',
] as const;

function refuseRetiredEnvVars(env: Record<string, string | undefined>): void {
  for (const key of RETIRED_ENV_VARS) {
    if (env[key]?.trim()) {
      throw new Error(`${key} is retired`);
    }
  }
}

const schema = z.object({
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(65535))
    .prefault('3001'),
});

export function readConfig(env: Record<string, string | undefined>) {
  refuseRetiredEnvVars(env);
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Report field names only; future configuration may contain credentials.
    throw new Error(
      `Invalid API configuration: ${parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    );
  }
  return { host: parsed.data.API_HOST, port: parsed.data.API_PORT };
}