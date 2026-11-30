import type { Transaction, TransactionPolicy } from '@offscreen/db';
import { LibraryError } from '../server/capture.js';

export type LibraryTransactionKind =
  | 'read'
  | 'reference'
  | 'opening'
  | 'mutation'
  | 'seal'
  | 'prepare'
  | 'custody';

const POLICY_NAMES: Readonly<Record<LibraryTransactionKind, string>> = {
  read: 'library.read',
  reference: 'library.reference',
  opening: 'library.opening',
  mutation: 'library.mutation',
  seal: 'library.seal',
  prepare: 'library.prepare',
  custody: 'library.custody',
};

const BASE_TIMEOUT_MS = 5_000;
const BASE_STATEMENT_TIMEOUT_MS = 2_000;
const BASE_LOCK_TIMEOUT_MS = 1_000;

function clipTimeouts(remainingMs: number): Readonly<{
  timeoutMs: number;
  statementTimeoutMs: number;
  lockTimeoutMs: number;
}> {
  return {
    timeoutMs: Math.min(BASE_TIMEOUT_MS, remainingMs),
    statementTimeoutMs: Math.min(BASE_STATEMENT_TIMEOUT_MS, remainingMs),
    lockTimeoutMs: Math.min(BASE_LOCK_TIMEOUT_MS, remainingMs),
  };
}

export function libraryPolicy(
  kind: LibraryTransactionKind,
  remainingMs: number,
): TransactionPolicy {
  if (!Number.isInteger(remainingMs) || remainingMs <= 0) {
    throw new LibraryError('not-eligible');
  }

  const timeouts = clipTimeouts(remainingMs);
  const name = POLICY_NAMES[kind];

  if (kind === 'read') {
    return {
      name,
      workload: 'interactive',
      isolation: 'repeatable read',
      readOnly: true,
      retry: 'none',
      ...timeouts,
    };
  }

  if (kind === 'reference') {
    return {
      name,
      workload: 'admin',
      isolation: 'read committed',
      readOnly: false,
      retry: 'none',
      ...timeouts,
    };
  }

  return {
    name,
    workload: 'worker',
    isolation: 'read committed',
    readOnly: false,
    retry: 'none',
    ...timeouts,
  };
}

export function useCallerTransaction<T extends Transaction>(tx: T): T {
  return tx;
}