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
