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

/**
 * A message that the role declared is written as it is, at the level the role gave it; any other as
 * `worker diagnostic`, which is trouble (WRK-36).
 */
export function toRoleDiagnostic(
  declared: ReadonlyMap<string, 'info' | 'error'>,
  message: string,
): { level: 'info' | 'error'; message: string } {
  const level = declared.get(message);
  return level === undefined
    ? { level: 'error', message: 'worker diagnostic' }
    : { level, message };
}

/** Why a start failed, as a fixed part and a known code alone (WRK-79); empty for any other failure. */
export function toFailureFields(error: unknown): {
  failed?: string;
  code?: string;
  role?: string;
} {
  if (error instanceof ConfigurationError) {
    // The names stand on stderr (WRK-2).
    return { failed: 'settings' };
  }
  if (!(error instanceof CannotReachError)) {
    return {};
  }
  const code = findKnownCode(error.cause);
  return {
    failed: error.failed,
    ...(code !== undefined && { code }),
    ...(error.role !== undefined && { role: error.role }),
  };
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

/** The host's unit spans and the content-free scopes that the role declares (WRK-63). */
export function isExportedScope(
  name: string,
  roleScopes: ReadonlySet<string>,
): boolean {
  return name === WORKER_SCOPE || roleScopes.has(name);
}
