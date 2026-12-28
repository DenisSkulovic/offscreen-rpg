import type { MigrationMeta } from 'drizzle-orm/migrator';
import type { Client } from 'pg';
import {
  describeMigrationFailure,
  describeMigrationSuccess,
  readMigrationTarget,
} from './migrate-command.rules.js';
import type { MigrateOutcome } from './migrate-command.rules.js';
import {
  MigrationRefusedError,
  MigrationUnconfirmedError,
} from './migration.errors.js';
import {
  assertAllowedUrl,
  assertExpectedIdentity,
  assertLedgerPrefix,
  assertOrderedHistory,
} from './migration.rules.js';
import type { MigrationTarget } from './migration.types.js';
import type { MigratorClient } from './migrator.client.js';
import type { TargetDatabaseRepository } from './target-database.repository.js';

/** Applying the reviewed history to one database, only after exact checks of the target. */
export class MigrationService {
  constructor(
    private readonly migrator: MigratorClient,
    private readonly target: TargetDatabaseRepository,
  ) {}

  /**
   * Applies the pending entries of the reviewed history in `migrationsFolder` with the native
   * Drizzle migrator, on one dedicated connection, after checking the exact target. On a
   * database that is ahead of that history it applies nothing and returns the number of
   * further entries, otherwise 0. Rejects
   * with `MigrationRefusedError` before any change, or `MigrationUnconfirmedError` once
   * applying began: then read the ledger; never replay blindly.
   */
  async applyMigrations(
    target: MigrationTarget,
    migrationsFolder: string,
  ): Promise<number> {
    assertAllowedUrl(target.connectionString);
    const history = this.readHistory(migrationsFolder);
    let ahead = 0;
    await this.migrator.onDedicatedConnection(
      target.connectionString,
      async (connection) => {
        // Before any change: the exact target, the session lock, then the ledger and schema.
        await this.checkIdentity(connection, target);
        await this.lockTarget(connection);
        ahead = await this.checkContents(connection, history);
        if (ahead === 0) {
          await this.applyAndConfirm(connection, history, migrationsFolder);
        }
      },
    );
    return ahead;
  }

  /** The `migrate` command: what one run of it did, and the one line it prints. */
  async migrateFromEnvironment(
    env: Readonly<Record<string, string | undefined>>,
    folderArgument: string | undefined,
  ): Promise<MigrateOutcome> {
    const read = readMigrationTarget(env, folderArgument);
    if ('refused' in read) {
      return read.refused;
    }
    try {
      const ahead = await this.applyMigrations(read.target, read.folder);
      return describeMigrationSuccess(ahead);
    } catch (error) {
      return { applied: false, line: describeMigrationFailure(error) };
    }
  }

  private readHistory(folder: string): MigrationMeta[] {
    let history: MigrationMeta[];
    try {
      history = this.migrator.readHistory(folder);
    } catch {
      throw new MigrationRefusedError('folder');
    }
    assertOrderedHistory(history);
    return history;
  }

  /** The connection is the expected role on the expected writable database, and that role is ordinary. */
  private async checkIdentity(connection: Client, target: MigrationTarget) {
    const identity = await this.target.findIdentity(connection);
    assertExpectedIdentity(identity, target);
    if (await this.target.isPrivilegedRole(connection)) {
      throw new MigrationRefusedError('privileged-role');
    }
  }

  private async lockTarget(connection: Client): Promise<void> {
    await this.target.setSearchPath(connection);
    if (!(await this.target.tryLock(connection))) {
      throw new MigrationRefusedError('lock-busy');
    }
    await this.target.setLockTimeout(connection);
  }

  private async checkContents(
    connection: Client,
    history: readonly MigrationMeta[],
  ): Promise<number> {
    const applied = await this.target.readLedger(connection);
    const ahead = assertLedgerPrefix(history, applied);
    if (applied.length === 0 && (await this.target.isOccupied(connection))) {
      // A missing ledger is not permission to adopt unrelated objects.
      throw new MigrationRefusedError('occupied-without-ledger');
    }
    return ahead;
  }

  /** Apply in one native transaction, then require the ledger to record the full history. */
  private async applyAndConfirm(
    connection: Client,
    history: readonly MigrationMeta[],
    migrationsFolder: string,
  ): Promise<void> {
    try {
      await this.migrator.applyPending(connection, migrationsFolder);
      const recorded = await this.target.readLedger(connection);
      assertLedgerPrefix(history, recorded);
      if (recorded.length !== history.length) {
        throw new MigrationRefusedError('ledger-mismatch', recorded.length);
      }
    } catch (error) {
      throw new MigrationUnconfirmedError(error);
    }
  }
}
