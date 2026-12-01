/**
 * LIB-E1-12 R12-01: test-only managed-transaction policy for native fixture writes. Mirrors the write
 * defaults of `src/internal/transaction.ts`; fixture callers keep their own policy names and still run
 * inside the managed `database.transaction` (no raw pg). Not production code.
 */
import type { TransactionPolicy } from '@offscreen/db';

export function nativeWritePolicy(name: string): TransactionPolicy {
  return {
    name,
    workload: 'worker',
    isolation: 'read committed',
    readOnly: false,
    retry: 'none',
    timeoutMs: 5000,
    statementTimeoutMs: 2000,
    lockTimeoutMs: 1000,
  };
}

/**
 * LIB-E1-12 R12-02: policy for the one fresh fixture-schema setup transaction. Same shape as every
 * native write policy; larger bounds because DDL for eleven tables is one managed unit.
 */
export function nativeSchemaSetupPolicy(): TransactionPolicy {
  return { ...nativeWritePolicy('library.fixture-schema-setup'), timeoutMs: 15_000, statementTimeoutMs: 10_000, lockTimeoutMs: 1000 };
}

/** The complete policy as SQL for an owned single-connection transaction (no field is dropped). */
export function policyTransactionSql(policy: TransactionPolicy): Readonly<{ begin: string; setLocal: readonly string[] }> {
  const ms = (name: string, v: number): string => {
    if (!Number.isSafeInteger(v) || v <= 0) throw new Error(`invalid-policy-${name}`);
    return String(v);
  };
  if (policy.retry !== 'none') throw new Error('invalid-policy-retry');
  return {
    begin: `BEGIN ISOLATION LEVEL ${policy.isolation.toUpperCase()} ${policy.readOnly ? 'READ ONLY' : 'READ WRITE'}`,
    setLocal: [
      `SET LOCAL statement_timeout = ${ms('statement', policy.statementTimeoutMs)}`,
      `SET LOCAL lock_timeout = ${ms('lock', policy.lockTimeoutMs)}`,
      `SET LOCAL idle_in_transaction_session_timeout = ${ms('timeout', policy.timeoutMs)}`,
    ],
  };
}

// Compile-time proof that the helper's result type is exactly the DB package policy (all fields).
type Exact<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
export const NATIVE_POLICY_TYPE_EXACT: Exact<ReturnType<typeof nativeWritePolicy>, TransactionPolicy> = true;
