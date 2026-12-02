import { sql } from 'drizzle-orm';
import {
  acquireTransactionAdvisoryLock,
  type Transaction,
} from '@offscreen/db';

const LEGACY_FINANCIAL_ADVISORY_LOCK_KEY = 714092631;

const LEGACY_FINANCIAL_FENCE_REFUSAL =
  'Legacy financial mutation is not permitted under the current inference paid lane.';

const LEGACY_FINANCIAL_NESTED_REFUSAL =
  'Legacy financial fence scope is already active on this transaction.';

const activeLegacyFinancialFences = new WeakSet<Transaction>();

const ALLOWED_PISTINE_MODES = new Set(['disabled', 'legacy-retained']);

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
  const result = await tx.execute(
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

export async function withLegacyFinancialFence<T>(
  tx: Transaction,
  body: () => Promise<T>,
): Promise<T> {
  if (activeLegacyFinancialFences.has(tx)) {
    throw new Error(LEGACY_FINANCIAL_NESTED_REFUSAL);
  }
  await assertLegacyFinancialWrite(tx);
  activeLegacyFinancialFences.add(tx);
  try {
    return await body();
  } finally {
    activeLegacyFinancialFences.delete(tx);
  }
}

export function requireLegacyFinancialFence(tx: Transaction): void {
  if (!activeLegacyFinancialFences.has(tx)) {
    throw new Error(LEGACY_FINANCIAL_FENCE_REFUSAL);
  }
}