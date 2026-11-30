import { sql } from 'drizzle-orm';
import {
  acquireTransactionAdvisoryLock,
  type Transaction,
  type TransactionPolicy,
} from '@offscreen/db';

const LEGACY_FINANCIAL_ADVISORY_LOCK_KEY = 714092631;

const LEGACY_FINANCIAL_FENCE_REFUSAL =
  'Legacy financial mutation is not permitted under the current inference paid lane.';

const ALLOWED_PISTINE_MODES = new Set(['disabled', 'legacy-retained']);

export function executeChamberSql(
  tx: Transaction,
  query: ReturnType<typeof sql>,
): ReturnType<Transaction['execute']> {
  // Chamber and @offscreen/db resolve the same drizzle-orm package as two
  // TypeScript module instances. The query text is unchanged.
  return tx.execute(query as unknown as Parameters<Transaction['execute']>[0]);
}

export const chamberLegacyFinancialTransactionPolicy = {
  name: 'database.transaction',
  workload: 'admin',
  isolation: 'read committed',
  readOnly: false,
  retry: 'none',
  timeoutMs: 10_000,
  statementTimeoutMs: 5_000,
  lockTimeoutMs: 2_000,
} as const satisfies TransactionPolicy;

function readLaneRows(result: { rows?: unknown }): Record<string, unknown>[] {
  if (!Array.isArray(result.rows)) {
    return [];
  }
  return result.rows.filter(
    (row): row is Record<string, unknown> =>
      typeof row === 'object' && row !== null,
  );
}

function readLaneMode(row: Record<string, unknown>): string | null {
  const value = row.mode;
  if (typeof value === 'string') {
    return value;
  }
  if (value === null || value === undefined) {
    return null;
  }
  return String(value);
}

function readActivationReceipt(row: Record<string, unknown>): unknown {
  return row.activation_receipt ?? null;
}

function isNullActivationReceipt(receipt: unknown): boolean {
  return receipt === null || receipt === undefined;
}

export async function assertLegacyFinancialWrite(tx: Transaction): Promise<void> {
  await acquireTransactionAdvisoryLock(tx, LEGACY_FINANCIAL_ADVISORY_LOCK_KEY);
  const result = await executeChamberSql(
    tx,
    sql`SELECT mode, activation_receipt FROM inference_paid_lane WHERE id='primary'`,
  );
  const rows = readLaneRows(result);
  if (rows.length !== 1) {
    throw new Error(LEGACY_FINANCIAL_FENCE_REFUSAL);
  }
  const row = rows[0]!;
  const mode = readLaneMode(row);
  const activationReceipt = readActivationReceipt(row);
  if (
    mode === null ||
    !ALLOWED_PISTINE_MODES.has(mode) ||
    !isNullActivationReceipt(activationReceipt)
  ) {
    throw new Error(LEGACY_FINANCIAL_FENCE_REFUSAL);
  }
}