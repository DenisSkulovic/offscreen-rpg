import { sql } from 'drizzle-orm';
import { inferenceOperation } from '../schema/operations.js';
import {
  acquireTransactionAdvisoryLock,
  DatabaseTransactionError,
  type Database,
  type Transaction,
} from '@offscreen/db';
import type {
  CustodyCode,
  LockedMethod,
  LockedTransactionKind,
  ProtectedTargetIdentity,
  Result,
  RuntimeLockedMethod,
  OperatorLockedMethod,
  TrustedAuthority,
  TrustedAuthorityRole,
} from '../contracts.js';
import { loadSessionCatalog } from './session-catalog.js';
import {
  validateProtectedSession,
  type ProtectedSessionSnapshot,
} from './session-policy.js';

export { validateProtectedSession, type ProtectedSessionSnapshot };

export const CUSTODY_ADVISORY_LOCK_KEY = 714_092_631;

const RUNTIME_METHODS = new Set<RuntimeLockedMethod>([
  'openOperation',
  'resolveInvocation',
  'reserveAttempt',
  'authorizeDispatch',
  'finishAttempt',
  'inspectOperation',
  'closeOperation',
]);

const OPERATOR_METHODS = new Set<OperatorLockedMethod>([
  'inspectOperation',
  'publishScopeSnapshot',
  'bindGrant',
  'closeAbandonedOperation',
  'reconcileClaimedAttempt',
]);

class ProtectedSessionRefusedError extends Error {
  constructor() {
    super('protected session refused');
    this.name = 'ProtectedSessionRefusedError';
  }
}

function isMethodAllowed(
  authorityRole: TrustedAuthorityRole,
  method: LockedMethod,
): boolean {
  if (authorityRole === 'runtime') {
    return RUNTIME_METHODS.has(method as RuntimeLockedMethod);
  }
  return OPERATOR_METHODS.has(method as OperatorLockedMethod);
}

function policyForKind(
  kind: LockedTransactionKind,
  role: TrustedAuthorityRole,
): Parameters<Database['transaction']>[0] {
  const workload = role === 'operator' ? 'admin' : 'worker';
  if (
    kind === 'settlement' ||
    kind === 'close' ||
    kind === 'recovery'
  ) {
    return {
      name: 'database.transaction',
      workload,
      isolation: 'read committed',
      readOnly: false,
      retry: 'none',
      timeoutMs: 10_000,
      statementTimeoutMs: 5_000,
      lockTimeoutMs: 2_000,
    };
  }
  return {
    name: 'database.transaction',
    workload,
    isolation: 'read committed',
    readOnly: false,
    retry: 'none',
    timeoutMs: 3_000,
    statementTimeoutMs: 2_000,
    lockTimeoutMs: 1_000,
  };
}

export async function verifyProtectedSession(
  tx: Transaction,
  target: ProtectedTargetIdentity,
  role: TrustedAuthorityRole,
): Promise<void> {
  const snapshot = await loadSessionCatalog(tx, target, role);
  if (validateProtectedSession(snapshot, target, role) !== 'ok') {
    throw new ProtectedSessionRefusedError();
  }
}

export type CustodyStore = Readonly<{
  authority: TrustedAuthority;
  runLocked: <T>(
    method: LockedMethod,
    kind: LockedTransactionKind,
    callback: (tx: Transaction) => Promise<T>,
  ) => Promise<Result<T>>;
}>;

/**
 * The database transaction wrapper rolls back and rethrows the callback exception as an application-category DatabaseTransactionError whose
 * immediate cause is the original exception. The protected-session refusal is recognized directly or exactly one link deep, by identity of the
 * private class only: no message matching and no further cause traversal.
 */
function isProtectedSessionRefusal(error: unknown): boolean {
  if (error instanceof ProtectedSessionRefusedError) {
    return true;
  }
  return (
    error instanceof DatabaseTransactionError &&
    error.category === 'application' &&
    error.cause instanceof ProtectedSessionRefusedError
  );
}

function mapTransactionError(error: unknown): CustodyCode {
  if (isProtectedSessionRefusal(error)) {
    return 'not-authorized';
  }
  if (
    error instanceof DatabaseTransactionError &&
    (error.category === 'unavailable' || error.category === 'timeout')
  ) {
    return 'db-unavailable';
  }
  return 'invalid-state';
}

export function createCustodyStore(
  database: Pick<Database, 'transaction'>,
  trustedAuthority: TrustedAuthority,
): CustodyStore {
  const authority = Object.freeze({
    ...trustedAuthority,
    target: Object.freeze({ ...trustedAuthority.target }),
    route: Object.freeze({ ...trustedAuthority.route }),
  });

  async function runLocked<T>(
    method: LockedMethod,
    kind: LockedTransactionKind,
    callback: (tx: Transaction) => Promise<T>,
  ): Promise<Result<T>> {
    if (!isMethodAllowed(authority.role, method)) {
      return { kind: 'refused', code: 'not-authorized' };
    }

    try {
      const value = await database.transaction(
        policyForKind(kind, authority.role),
        async (tx) => {
          await tx.execute(
            sql`SET LOCAL search_path TO pg_catalog, public`,
          );
          await acquireTransactionAdvisoryLock(tx, CUSTODY_ADVISORY_LOCK_KEY);
          await verifyProtectedSession(tx, authority.target, authority.role);
          return callback(tx);
        },
      );
      return { kind: 'ok', value };
    } catch (error: unknown) {
      if (
        error instanceof DatabaseTransactionError &&
        error.category === 'commit-unknown'
      ) {
        return { kind: 'unknown', code: 'commit-unknown' };
      }
      return { kind: 'refused', code: mapTransactionError(error) };
    }
  }

  return Object.freeze({
    authority,
    runLocked,
  });
}

export async function readDbNowMs(tx: Transaction): Promise<number | null> {
  const [clock] = await tx
    .select({ now: sql<Date>`clock_timestamp()` })
    .from(inferenceOperation)
    .limit(1);
  if (!clock) {
    return Date.now();
  }
  const ms = clock.now.getTime();
  return Number.isSafeInteger(ms) ? ms : null;
}