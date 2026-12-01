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

// Compile-time proof that the helper's result type is exactly the DB package policy (all fields).
type Exact<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
export const NATIVE_POLICY_TYPE_EXACT: Exact<ReturnType<typeof nativeWritePolicy>, TransactionPolicy> = true;
