// What the Worker lets into its records and its exported traces.
import { WORKER_SCOPE } from './queue/observation/unit.types.js';

/** The role's own messages that are logged as written. */
const ROLE_DIAGNOSTICS: ReadonlySet<string> = new Set([
  'database connection error',
  'redis error',
  'redis connection error',
  'agent_tracing_config_invalid',
  'agent_tracing_span_rejected',
  'agent_tracing_shutdown_failed',
  'agent_tracing_start_failed',
]);

/** What a record of the Temporal SDK says about its unit or worker, never what the unit carried. */
const SDK_FIELDS: ReadonlySet<string> = new Set([
  'activityId',
  'activityType',
  'attempt',
  'durationMs',
  'isLocal',
  'namespace',
  'runId',
  'state',
  'taskQueue',
  'workflowId',
  'workflowRunId',
  'workflowType',
]);

/** The host's unit spans and the content-free ones the role's packages declare (WRK-63). */
const EXPORTED_SCOPES: ReadonlySet<string> = new Set([
  WORKER_SCOPE,
  'offscreen.story-play',
  'offscreen.model-execution',
]);

export function roleDiagnosticMessage(message: string): string {
  return ROLE_DIAGNOSTICS.has(message) ? message : 'worker diagnostic';
}

/** The SDK puts an error's text after a colon in its message, and the error itself in the fields (WRK-35). */
export function sdkRecord(
  message: string,
  fields: Readonly<Record<string, unknown>> = {},
): { message: string; fields: Record<string, unknown> } {
  const [fixed = ''] = message.split(':', 1);
  return {
    message: fixed,
    fields: Object.fromEntries(
      Object.entries(fields).filter(([name]) => SDK_FIELDS.has(name)),
    ),
  };
}

export function attemptEndLevel(outcome: string): 'info' | 'warn' {
  return outcome === 'published' ? 'info' : 'warn';
}

export function isExportedScope(name: string): boolean {
  return EXPORTED_SCOPES.has(name);
}
