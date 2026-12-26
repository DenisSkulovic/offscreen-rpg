import {
  MigrationRefusedError,
  MigrationUnconfirmedError,
} from './migration.errors.js';
import type { MigrationTarget } from './migration.types.js';

/** What one run of the migrate command did, and the one line it prints. */
export interface MigrateOutcome {
  readonly applied: boolean;
  readonly line: string;
}

/** The explicit migrator target: nothing is inferred from runtime credentials or defaults. */
const VARIABLES = [
  'DATABASE_URL',
  'DB_MIGRATE_EXPECTED_DATABASE',
  'DB_MIGRATE_EXPECTED_ROLE',
] as const;

/** The target the three variables name, or the outcome that names the missing ones. */
export function readMigrationTarget(
  env: Readonly<Record<string, string | undefined>>,
): { readonly target: MigrationTarget } | { readonly refused: MigrateOutcome } {
  const {
    DATABASE_URL: connectionString,
    DB_MIGRATE_EXPECTED_DATABASE: expectedDatabase,
    DB_MIGRATE_EXPECTED_ROLE: expectedRole,
  } = env;
  if (
    connectionString === undefined ||
    connectionString === '' ||
    expectedDatabase === undefined ||
    expectedDatabase === '' ||
    expectedRole === undefined ||
    expectedRole === ''
  ) {
    const missing = VARIABLES.filter((name) => (env[name] ?? '') === '');
    return {
      refused: {
        applied: false,
        line: `Migration not started: ${missing.join(', ')} not set.`,
      },
    };
  }
  return { target: { connectionString, expectedDatabase, expectedRole } };
}

/** The folder the command's argument names, or the outcome that says it is missing. */
export function readMigrationFolder(
  argument: string | undefined,
): { readonly folder: string } | { readonly refused: MigrateOutcome } {
  if (argument === undefined || argument === '') {
    return {
      refused: {
        applied: false,
        line: 'Migration not started: no migrations folder given.',
      },
    };
  }
  return { folder: argument };
}

/** One line for the operator: never SQL, a URL, a database identifier or a driver message. */
export function describeMigrationFailure(error: unknown): string {
  if (error instanceof MigrationRefusedError) {
    return `${error.message}. Nothing was changed.`;
  }
  if (error instanceof MigrationUnconfirmedError) {
    return error.message;
  }
  return 'Migration failed before applying anything: the database could not be reached, did not answer or refused a check.';
}
