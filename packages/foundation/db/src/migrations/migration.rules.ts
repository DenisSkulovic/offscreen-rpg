import type { MigrationMeta } from 'drizzle-orm/migrator';
import { MigrationRefusedError } from './migration.errors.js';
import type { LedgerRow, MigrationTarget } from './migration.types.js';

/** What the target's session says about itself. */
export interface SessionIdentity {
  readonly session_user: string;
  readonly current_user: string;
  readonly db: string;
  readonly recovery: boolean;
}

/** URL parameters that cannot change the role, database, schema or the run's own bounds. */
const ALLOWED_URL_PARAMS = new Set([
  'sslmode',
  'sslrootcert',
  'sslcert',
  'sslkey',
  'application_name',
]);

export function assertAllowedUrl(connectionString: string): void {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new MigrationRefusedError('url');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new MigrationRefusedError('url');
  }
  for (const key of url.searchParams.keys()) {
    if (!ALLOWED_URL_PARAMS.has(key)) {
      throw new MigrationRefusedError('url-option');
    }
  }
}

/**
 * The native migrator applies an entry only when its timestamp is later than the last
 * recorded one, so the timestamps must strictly increase for history order to be apply
 * order. Everything else about the history's shape is reviewed by tools/db-migrations
 * `check:history`.
 */
export function assertOrderedHistory(history: readonly MigrationMeta[]): void {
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
}

/** The connection is the expected role on the expected writable database. */
export function assertExpectedIdentity(
  identity: SessionIdentity | undefined,
  target: MigrationTarget,
): void {
  if (
    identity?.session_user !== target.expectedRole ||
    identity.current_user !== target.expectedRole ||
    identity.db !== target.expectedDatabase ||
    identity.recovery
  ) {
    throw new MigrationRefusedError('identity');
  }
}

/**
 * Wherever the history and the ledger both have an entry, it is the same one. Returns how many
 * further entries a ledger that holds the whole history records: the database is then ahead.
 */
export function assertLedgerPrefix(
  history: readonly MigrationMeta[],
  ledger: readonly LedgerRow[],
): number {
  ledger.slice(0, history.length).forEach((row, entry) => {
    const expected = history[entry];
    if (
      expected === undefined ||
      row.hash !== expected.hash ||
      Number(row.created_at) !== expected.folderMillis
    ) {
      throw new MigrationRefusedError('ledger-mismatch', entry);
    }
  });
  // A history that shares no entry with the ledger is no earlier version of what made it.
  if (history.length === 0 && ledger.length > 0) {
    throw new MigrationRefusedError('ledger-mismatch', 0);
  }
  return Math.max(0, ledger.length - history.length);
}
