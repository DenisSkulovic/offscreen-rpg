import type { MigrationMeta } from 'drizzle-orm/migrator';
import {
  AppliedMigrationPrefixError,
  type AppliedMigrationLedgerRow,
} from './journal';

export class MigrationLockBusyError extends Error {
  constructor() {
    super('Another database migration is running; retry after it finishes.');
    this.name = 'MigrationLockBusyError';
  }
}

export type MigrationRunnerOps = {
  connect(): Promise<void>;
  tryLock(): Promise<boolean>;
  setLockTimeout(): Promise<void>;
  readLedger(): Promise<readonly AppliedMigrationLedgerRow[]>;
  migrateVerified(entries: MigrationMeta[]): Promise<void>;
  close(): Promise<void>;
  get connectionError(): Error | undefined;
};

type StepResult =
  { outcome: 'success' } | { outcome: 'failure'; error: unknown };

/**
 * Runs the migration orchestration in a fixed order. Fake implementations record
 * calls without standing up PostgreSQL.
 */
export async function runMigrationWithOps(
  ops: MigrationRunnerOps,
  verifiedEntries: MigrationMeta[],
  assertLedger: (rows: readonly AppliedMigrationLedgerRow[]) => void,
): Promise<void> {
  let primary: StepResult = { outcome: 'success' };
  let closeStep: StepResult = { outcome: 'success' };

  try {
    // Connect and take the session-scoped migration advisory lock.
    await ops.connect();
    const acquired = await ops.tryLock();
    if (!acquired) {
      throw new MigrationLockBusyError();
    }
    await ops.setLockTimeout();

    // Pre-DDL ledger validation: applied prefix must match journal order.
    const ledger = await ops.readLedger();
    assertLedger(ledger);

    // Execute verified journal entries under the held lock.
    await ops.migrateVerified(verifiedEntries);
    let connectionError = ops.connectionError;
    if (connectionError) {
      throw connectionError;
    }

    // Post-DDL verification: ledger length and prefix must match journal.
    const postRows = await ops.readLedger();
    assertLedger(postRows);
    if (postRows.length !== verifiedEntries.length) {
      throw new AppliedMigrationPrefixError('length', postRows.length);
    }
    connectionError = ops.connectionError;
    if (connectionError) {
      throw connectionError;
    }
  } catch (error) {
    primary = { outcome: 'failure', error };
  } finally {
    // Cleanup: close the migration connection; a close failure is recorded separately.
    try {
      await ops.close();
    } catch (error) {
      closeStep = { outcome: 'failure', error };
    }
  }

  // A failed close must not replace an earlier migration or connection failure.
  if (primary.outcome === 'failure') {
    throw primary.error;
  }
  if (closeStep.outcome === 'failure') {
    throw closeStep.error;
  }
}
