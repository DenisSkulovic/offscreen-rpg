// What the Worker lets into its records and its exported traces.
import { constants } from 'node:os';
import { ConfigurationError } from '../config/env.errors.js';
import { WORKER_SCOPE } from './queue/observation/unit.types.js';
import { CannotReachError } from './startup.errors.js';

/** The codes of the system and of a name that was not found: a fixed list, so none holds foreign text. */
const SYSTEM_CODES: ReadonlySet<string> = new Set([
  ...Object.keys(constants.errno),
  'ENOTFOUND',
  'EAI_AGAIN',
]);

/** Those gRPC statuses that tell an operator why Temporal did not serve a start. */
const GRPC_CODES: ReadonlyMap<unknown, string> = new Map([
  [4, 'DEADLINE_EXCEEDED'],
  [5, 'NOT_FOUND'],
  [7, 'PERMISSION_DENIED'],
  [14, 'UNAVAILABLE'],
  [16, 'UNAUTHENTICATED'],
]);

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

/** Why a start failed, as a fixed part and a known code alone (WRK-79); empty for any other failure. */
export function toFailureFields(error: unknown): {
  failed?: string;
  code?: string;
} {
  if (error instanceof ConfigurationError) {
    // The names stand on stderr (WRK-2).
    return { failed: 'settings' };
  }
  if (!(error instanceof CannotReachError)) {
    return {};
  }
  const code = findKnownCode(error.cause);
  return { failed: error.failed, ...(code !== undefined && { code }) };
}

/** The first known code of the error or of what caused it: Temporal's client wraps the status. */
function findKnownCode(error: unknown): string | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }
  const code = 'code' in error ? error.code : undefined;
  return typeof code === 'string' && SYSTEM_CODES.has(code)
    ? code
    : (GRPC_CODES.get(code) ?? findKnownCode(error.cause));
}

export function attemptEndLevel(outcome: string): 'info' | 'warn' {
  return outcome === 'published' ? 'info' : 'warn';
}

export function isExportedScope(name: string): boolean {
  return EXPORTED_SCOPES.has(name);
}
