// What the Worker lets into its records and its exported traces.
import { WORKER_SCOPE } from './queue/observation/unit.types.js';

/** One for each connection of the role and each word of a report (WRK-89). */
const REDIS_RECORDS = ['commands', 'previews'].flatMap((connection) =>
  ['unreachable', 'rejected', 'silent', 'lost', 'restored'].map(
    (report) => `redis ${connection} connection ${report}`,
  ),
);

/** The role's own messages that are logged as written. */
const ROLE_DIAGNOSTICS: ReadonlySet<string> = new Set([
  'database connection error',
  ...REDIS_RECORDS,
  'agent_tracing_config_invalid',
  'agent_tracing_span_rejected',
  'agent_tracing_shutdown_failed',
  'agent_tracing_start_failed',
]);

/** The host's unit spans and the content-free ones the role's packages declare (WRK-63, WRK-78). */
const EXPORTED_SCOPES: ReadonlySet<string> = new Set([
  WORKER_SCOPE,
  'offscreen.story-play',
  'offscreen.model-execution',
]);

export function roleDiagnosticMessage(message: string): string {
  return ROLE_DIAGNOSTICS.has(message) ? message : 'worker diagnostic';
}

/** A return is news, not trouble (WRK-89). */
export function roleDiagnosticLevel(message: string): 'info' | 'error' {
  return REDIS_RECORDS.includes(message) && message.endsWith(' restored')
    ? 'info'
    : 'error';
}

export function attemptEndLevel(outcome: string): 'info' | 'warn' {
  return outcome === 'published' ? 'info' : 'warn';
}

export function isExportedScope(name: string): boolean {
  return EXPORTED_SCOPES.has(name);
}
