import {
  MigrationRefusedError,
  MigrationUnconfirmedError,
} from './migration.errors.js';
import type { MigrationTarget } from './migration.types.js';

/** What one run of the migrate command did, and the one line it prints. */
export interface MigrateOutcome {
  readonly succeeded: boolean;
  readonly line: string;
}

/** The explicit migrator target: nothing is inferred from runtime credentials or defaults. */
const VARIABLES = [
  'DATABASE_URL',
  'DB_MIGRATE_EXPECTED_DATABASE',
  'DB_MIGRATE_EXPECTED_ROLE',
] as const;

/** The target the variables name and the folder of the argument, or one line naming all that is missing. */
export function readMigrationTarget(
  env: Readonly<Record<string, string | undefined>>,
  folder: string | undefined,
):
  | { readonly target: MigrationTarget; readonly folder: string }
  | { readonly refused: MigrateOutcome } {
  const {
    DATABASE_URL: connectionString,
    DB_MIGRATE_EXPECTED_DATABASE: expectedDatabase,
    DB_MIGRATE_EXPECTED_ROLE: expectedRole,
  } = env;
  if (
    !isSet(folder) ||
    !isSet(connectionString) ||
    !isSet(expectedDatabase) ||
    !isSet(expectedRole)
  ) {
    const missing = [
      ...(isSet(folder) ? [] : ['migrations folder argument']),
      ...VARIABLES.filter((name) => !isSet(env[name])),
    ];
    return {
      refused: {
        succeeded: false,
        line: `Migration not started: ${missing.join(', ')} not set.`,
      },
    };
  }
  return {
    target: { connectionString, expectedDatabase, expectedRole },
    folder,
  };
}

/** The line of a run that succeeded, `ahead` entries behind what the database holds. */
export function describeMigrationSuccess(ahead: number): MigrateOutcome {
  return {
    succeeded: true,
    line:
      ahead === 0
        ? 'Database migrations applied.'
        : `The database is ahead of this version by ${String(ahead)} migration(s). Nothing was changed.`,
  };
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

function isSet(value: string | undefined): value is string {
  return value !== undefined && value !== '';
}
