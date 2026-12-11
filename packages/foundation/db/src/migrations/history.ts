import { readMigrationFiles, type MigrationMeta } from 'drizzle-orm/migrator';
import { MigrationRefusedError } from './errors';

/** One row of `drizzle.__drizzle_migrations`; `created_at` is a bigint, so it arrives as text. */
export interface LedgerRow {
  hash: unknown;
  created_at: unknown;
}

/**
 * Reads the reviewed history with Drizzle's own reader. The native migrator applies an
 * entry only when its timestamp is later than the last recorded one, so the timestamps
 * must strictly increase for history order to be apply order. Everything else about the
 * history's shape is reviewed by tools/db-migrations `check:history`.
 */
export function readHistory(folder: string): MigrationMeta[] {
  let history: MigrationMeta[];
  try {
    history = readMigrationFiles({ migrationsFolder: folder });
  } catch {
    throw new MigrationRefusedError('history');
  }
  let previous = 0;
  history.forEach((migration, entry) => {
    if (
      !Number.isSafeInteger(migration.folderMillis) ||
      migration.folderMillis <= previous
    ) {
      throw new MigrationRefusedError('history', entry);
    }
    previous = migration.folderMillis;
  });
  return history;
}

/** The ledger must be the history's first entries, in order, with the same hashes and timestamps. */
export function assertLedgerPrefix(
  history: readonly MigrationMeta[],
  ledger: readonly LedgerRow[],
): void {
  if (ledger.length > history.length) {
    throw new MigrationRefusedError('ledger-mismatch', history.length);
  }
  ledger.forEach((row, entry) => {
    const expected = history[entry];
    if (
      expected === undefined ||
      row.hash !== expected.hash ||
      Number(row.created_at) !== expected.folderMillis
    ) {
      throw new MigrationRefusedError('ledger-mismatch', entry);
    }
  });
}
