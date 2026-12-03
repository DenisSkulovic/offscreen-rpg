import { z } from 'zod';
import { Refusal } from '../diagnostics.js';

export const DEFAULT_STARTUP_TIMEOUT_MS = 90_000;
export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 35_000;

const timeoutMs = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(1000).max(600_000));

const nonemptyTrimmed = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.string().min(1));

const TASK_QUEUE_BASE = 'offscreen-worker-probe';
const taskQueuePattern = new RegExp(
  `^${TASK_QUEUE_BASE.replaceAll('-', '\\-')}$|^${TASK_QUEUE_BASE.replaceAll('-', '\\-')}-[a-zA-Z0-9-]+$`,
);

const temporalTaskQueue = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.string().min(1).max(100).regex(taskQueuePattern));

const lifecycleSchema = z.object({
  WORKER_HEALTH_HOST: z.string().min(1).default('0.0.0.0'),
  WORKER_HEALTH_PORT: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(65535))
    .prefault('3003'),
  WORKER_STARTUP_TIMEOUT_MS: timeoutMs.prefault(String(DEFAULT_STARTUP_TIMEOUT_MS)),
  WORKER_SHUTDOWN_TIMEOUT_MS: timeoutMs.prefault(String(DEFAULT_SHUTDOWN_TIMEOUT_MS)),
});

const inactiveSchema = lifecycleSchema.extend({
  WORKER_ROLE: z.literal('inactive').default('inactive'),
});

const temporalProbeSchema = lifecycleSchema.extend({
  WORKER_ROLE: z.literal('temporal-probe'),
  TEMPORAL_ADDRESS: nonemptyTrimmed,
  TEMPORAL_NAMESPACE: nonemptyTrimmed,
  TEMPORAL_TASK_QUEUE: temporalTaskQueue,
});

const schema = z.discriminatedUnion('WORKER_ROLE', [inactiveSchema, temporalProbeSchema]);

type LifecycleFields = {
  readonly healthHost: string;
  readonly healthPort: number;
  readonly startupTimeoutMs: number;
  readonly shutdownTimeoutMs: number;
};

export type InactiveWorkerConfig = LifecycleFields & { readonly role: 'inactive' };

export type TemporalProbeWorkerConfig = LifecycleFields & {
  readonly role: 'temporal-probe';
  readonly temporalAddress: string;
  readonly temporalNamespace: string;
  readonly temporalTaskQueue: string;
};

export type WorkerConfig = InactiveWorkerConfig | TemporalProbeWorkerConfig;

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

function toLifecycle(data: z.infer<typeof lifecycleSchema>): LifecycleFields {
  return {
    healthHost: data.WORKER_HEALTH_HOST,
    healthPort: data.WORKER_HEALTH_PORT,
    startupTimeoutMs: data.WORKER_STARTUP_TIMEOUT_MS,
    shutdownTimeoutMs: data.WORKER_SHUTDOWN_TIMEOUT_MS,
  };
}

export function readWorkerConfig(env: Readonly<Record<string, string | undefined>>): WorkerConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Refusal(refusalCodeForFields(issueFieldNames(parsed.error.issues)));
  }
  const lifecycle = toLifecycle(parsed.data);
  if (parsed.data.WORKER_ROLE === 'inactive') {
    return { ...lifecycle, role: 'inactive' };
  }
  return {
    ...lifecycle,
    role: 'temporal-probe',
    temporalAddress: parsed.data.TEMPORAL_ADDRESS,
    temporalNamespace: parsed.data.TEMPORAL_NAMESPACE,
    temporalTaskQueue: parsed.data.TEMPORAL_TASK_QUEUE,
  };
}